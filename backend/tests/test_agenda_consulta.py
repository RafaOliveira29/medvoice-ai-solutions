import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import BusinessRuleError
from app.models.enums import Papel
from app.repositories.appointment import AppointmentRepository
from app.schemas.auth import CurrentUser
from app.schemas.consultation import ConsultationCreate
from app.services.appointment import (
    MENSAGEM_AGENDAMENTO_DE_OUTRO_PACIENTE,
    MENSAGEM_AGENDAMENTO_JA_VINCULADO,
    MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO,
    MENSAGEM_TRANSICAO_INVALIDA,
)
from app.services.consultation import ConsultationService
from tests.test_agenda import ESPERA_MAXIMA, agenda, agendar, consultar, local, periodo

CHAVES_DA_RESPOSTA = {
    "id",
    "paciente_id",
    "medico_id",
    "data",
    "audio_path",
    "transcricao",
    "laudo",
    "status",
    "liberado_em",
    "erro_detalhe",
    "verificacao_laudo",
    "origem",
    "laudo_a_mao",
    "titulo",
    "clinica_origem",
    "medico_externo",
    "data_documento",
    "tem_arquivo",
    "nome_original",
}

def gravar(cliente: TestClient, paciente_id: int, appointment_id: Any = None) -> httpx.Response:
    corpo: dict[str, Any] = {"paciente_id": paciente_id}
    if appointment_id is not None:
        corpo["appointment_id"] = appointment_id
    return cliente.post("/consultations/", json=corpo)

def situacao_do_agendamento(appointment_id: int) -> tuple[str, Any]:
    status = consultar("SELECT status FROM appointments WHERE id = :id", id=appointment_id)
    return status, consultar("SELECT consultation_id FROM appointments WHERE id = :id", id=appointment_id)

def total_de_consultas() -> int:
    return consultar("SELECT count(*) FROM consultations")

def conta_do_medico(agenda: dict[str, int]) -> CurrentUser:
    return CurrentUser(id=agenda["medico"], name="Médico", email="m@teste.com", role=Papel.MEDICO)

@pytest.fixture
def agendado(agenda: dict[str, int], cliente_recepcionista: TestClient) -> int:
    return agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]

def test_gravar_sem_agendamento_continua_como_antes(
    agenda: dict[str, int], agendado: int, cliente_medico: TestClient
) -> None:
    resposta = gravar(cliente_medico, agenda["paciente"])

    assert resposta.status_code == 201
    assert set(resposta.json()) == CHAVES_DA_RESPOSTA
    assert resposta.json()["medico_id"] == agenda["medico"]
    assert resposta.json()["status"] == "pendente"
    assert resposta.json()["titulo"] == "Laudo Médico Gerado por IA"
    assert situacao_do_agendamento(agendado) == ("agendado", None)

def test_gravar_do_agendamento_vincula_e_marca_realizado_sem_campo_novo_na_resposta(
    agenda: dict[str, int], agendado: int, cliente_medico: TestClient
) -> None:
    resposta = gravar(cliente_medico, agenda["paciente"], agendado)
    lido = cliente_medico.get("/appointments", params=periodo()).json()[0]

    assert resposta.status_code == 201
    assert set(resposta.json()) == CHAVES_DA_RESPOSTA
    assert situacao_do_agendamento(agendado) == ("realizado", resposta.json()["id"])
    assert (lido["status"], lido["consultation_id"]) == ("realizado", resposta.json()["id"])
    assert resposta.json()["titulo"] == "Laudo Médico Gerado por IA"

def test_o_agendamento_confirmado_tambem_vira_realizado(
    agenda: dict[str, int], agendado: int, cliente_medico: TestClient, cliente_recepcionista: TestClient
) -> None:
    cliente_recepcionista.patch(f"/appointments/{agendado}/status", json={"status": "confirmado"})

    resposta = gravar(cliente_medico, agenda["paciente"], agendado)

    assert resposta.status_code == 201
    assert situacao_do_agendamento(agendado) == ("realizado", resposta.json()["id"])

def test_agendamento_de_outro_medico_responde_igual_ao_inexistente(
    agenda: dict[str, int], agendado: int, cliente_outro_medico: TestClient
) -> None:
    de_outro = gravar(cliente_outro_medico, agenda["paciente"], agendado)
    inexistente = gravar(cliente_outro_medico, agenda["paciente"], 999999)

    assert (de_outro.status_code, de_outro.json()) == (404, {"detail": MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO})
    assert (inexistente.status_code, inexistente.json()) == (de_outro.status_code, de_outro.json())
    assert situacao_do_agendamento(agendado) == ("agendado", None)
    assert total_de_consultas() == 0

def test_agendamento_de_outro_paciente_responde_409_e_nao_grava(
    agenda: dict[str, int], agendado: int, cliente_medico: TestClient
) -> None:
    resposta = gravar(cliente_medico, agenda["outro_paciente"], agendado)

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_AGENDAMENTO_DE_OUTRO_PACIENTE})
    assert situacao_do_agendamento(agendado) == ("agendado", None)
    assert total_de_consultas() == 0

def test_segundo_pedido_pelo_mesmo_agendamento_responde_409(
    agenda: dict[str, int], agendado: int, cliente_medico: TestClient
) -> None:
    primeiro = gravar(cliente_medico, agenda["paciente"], agendado)

    segundo = gravar(cliente_medico, agenda["paciente"], agendado)

    assert (segundo.status_code, segundo.json()) == (409, {"detail": MENSAGEM_AGENDAMENTO_JA_VINCULADO})
    assert situacao_do_agendamento(agendado) == ("realizado", primeiro.json()["id"])
    assert total_de_consultas() == 1

def test_agendamento_cancelado_responde_409_e_nao_grava(
    agenda: dict[str, int], agendado: int, cliente_medico: TestClient, cliente_recepcionista: TestClient
) -> None:
    cliente_recepcionista.patch(f"/appointments/{agendado}/status", json={"status": "cancelado"})

    resposta = gravar(cliente_medico, agenda["paciente"], agendado)

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_TRANSICAO_INVALIDA})
    assert situacao_do_agendamento(agendado) == ("cancelado", None)
    assert total_de_consultas() == 0

def test_agendamento_com_falta_responde_409_e_nao_grava(
    agenda: dict[str, int], agendado: int, cliente_medico: TestClient
) -> None:
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE appointments SET status = 'faltou' WHERE id = :id"), {"id": agendado})

    resposta = gravar(cliente_medico, agenda["paciente"], agendado)

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_TRANSICAO_INVALIDA})
    assert total_de_consultas() == 0

def test_realizado_cuja_consulta_foi_apagada_nao_aceita_outra_consulta(
    agenda: dict[str, int], agendado: int, cliente_medico: TestClient
) -> None:
    consulta = gravar(cliente_medico, agenda["paciente"], agendado).json()["id"]
    cliente_medico.delete(f"/consultations/{consulta}")

    resposta = gravar(cliente_medico, agenda["paciente"], agendado)

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_TRANSICAO_INVALIDA})
    assert situacao_do_agendamento(agendado) == ("realizado", None)
    assert total_de_consultas() == 0

def test_appointment_id_que_nao_e_numero_responde_422(agenda: dict[str, int], cliente_medico: TestClient) -> None:
    assert gravar(cliente_medico, agenda["paciente"], "abc").status_code == 422
    assert total_de_consultas() == 0

def test_falha_ao_gravar_o_vinculo_nao_deixa_consulta_orfa(
    monkeypatch: pytest.MonkeyPatch, agenda: dict[str, int], agendado: int
) -> None:
    def falhar(self: AppointmentRepository, *args: Any) -> None:
        raise RuntimeError("falha simulada")

    monkeypatch.setattr(AppointmentRepository, "atualizar", falhar)

    with SessionLocal() as db, pytest.raises(RuntimeError):
        ConsultationService(db).create_consultation(
            ConsultationCreate(paciente_id=agenda["paciente"], appointment_id=agendado), conta_do_medico(agenda)
        )

    assert total_de_consultas() == 0
    assert situacao_do_agendamento(agendado) == ("agendado", None)

def test_dois_pedidos_simultaneos_pelo_mesmo_agendamento_um_grava_e_o_outro_recebe_409(
    monkeypatch: pytest.MonkeyPatch, agenda: dict[str, int], agendado: int
) -> None:
    # os dois chegam juntos à leitura do agendamento: sem a trava da linha, os dois gravariam uma consulta
    juntos = threading.Barrier(2, timeout=ESPERA_MAXIMA)
    leitura_real = AppointmentRepository.get_para_atualizar

    def esperar_o_outro_e_ler(self: AppointmentRepository, appointment_id: int) -> Any:
        juntos.wait()
        return leitura_real(self, appointment_id)

    monkeypatch.setattr(AppointmentRepository, "get_para_atualizar", esperar_o_outro_e_ler)

    def tentar() -> str:
        with SessionLocal() as db:
            try:
                ConsultationService(db).create_consultation(
                    ConsultationCreate(paciente_id=agenda["paciente"], appointment_id=agendado),
                    conta_do_medico(agenda),
                )
                return "gravada"
            except BusinessRuleError as erro:
                return str(erro)

    with ThreadPoolExecutor(max_workers=2) as executor:
        tentativas = [executor.submit(tentar) for _ in range(2)]
        resultados = sorted(tentativa.result(timeout=ESPERA_MAXIMA) for tentativa in tentativas)

    assert resultados == sorted(["gravada", MENSAGEM_AGENDAMENTO_JA_VINCULADO])
    assert total_de_consultas() == 1
    assert situacao_do_agendamento(agendado)[0] == "realizado"
