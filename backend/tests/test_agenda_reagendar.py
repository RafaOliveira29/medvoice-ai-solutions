import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Any
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import BusinessRuleError, ForbiddenError
from app.models.enums import Papel
from app.repositories.appointment import AppointmentRepository
from app.schemas.appointment import AppointmentReschedule
from app.schemas.auth import CurrentUser
from app.services.appointment import (
    MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO,
    MENSAGEM_HORARIO_INDISPONIVEL,
    MENSAGEM_HORARIO_OCUPADO,
    MENSAGEM_MEDICO_INATIVO,
    MENSAGEM_MESMO_HORARIO,
    MENSAGEM_PACIENTE_JA_AGENDADO,
    MENSAGEM_REAGENDAMENTO_DEPOIS_DO_FIM,
    MENSAGEM_REAGENDAMENTO_SO_ATIVO,
    AppointmentService,
)
from tests.conftest import vincular_conta_do_paciente
from tests.test_agenda import ESPERA_MAXIMA, SEGUNDA, agenda, agendar, consultar, local

CHAVES_DA_RESPOSTA = {
    "id",
    "inicio",
    "fim",
    "status",
    "origem",
    "medico_id",
    "medico_nome",
    "medico_especialidade",
    "medico_especialidade_nome",
    "paciente_id",
    "paciente_nome",
    "consultation_id",
}
PROXIMA_SEGUNDA = SEGUNDA + timedelta(days=7)
CORPO_403 = {"detail": str(ForbiddenError())}

def reagendar(cliente: TestClient, agendamento: int, inicio: datetime, **extras: Any) -> httpx.Response:
    return cliente.patch(f"/appointments/{agendamento}/horario", json={"inicio": inicio.isoformat(), **extras})

def inserir(medico: int, paciente: int, inicio: datetime, status: str = "agendado") -> int:
    cancelado_em = inicio if status == "cancelado" else None
    with engine.begin() as conexao:
        return conexao.execute(
            text(
                "INSERT INTO appointments "
                "(medico_id, paciente_id, inicio, fim, status, origem, criado_por_user_id, cancelado_em) "
                "VALUES (:medico, :paciente, :inicio, :fim, :status, 'recepcao', :medico, :cancelado_em) RETURNING id"
            ),
            {
                "medico": medico,
                "paciente": paciente,
                "inicio": inicio,
                "fim": inicio + timedelta(minutes=30),
                "status": status,
                "cancelado_em": cancelado_em,
            },
        ).scalar_one()

def registro(agendamento: int) -> tuple[Any, ...]:
    with engine.connect() as conexao:
        return tuple(
            conexao.execute(
                text(
                    "SELECT medico_id, paciente_id, inicio, fim, status, origem, criado_por_user_id "
                    "FROM appointments WHERE id = :id"
                ),
                {"id": agendamento},
            ).one()
        )

@pytest.fixture
def agendado(agenda: dict[str, int], cliente_recepcionista: TestClient) -> int:
    return agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]

def test_recepcao_troca_data_e_hora_mantendo_paciente_medico_e_origem(
    agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient
) -> None:
    antes = registro(agendado)

    resposta = reagendar(cliente_recepcionista, agendado, local(15, 30, PROXIMA_SEGUNDA))
    corpo = resposta.json()

    assert resposta.status_code == 200
    assert set(corpo) == CHAVES_DA_RESPOSTA
    assert corpo["id"] == agendado
    assert datetime.fromisoformat(corpo["inicio"]) == local(15, 30, PROXIMA_SEGUNDA)
    assert datetime.fromisoformat(corpo["fim"]) == local(16, 0, PROXIMA_SEGUNDA)
    assert (corpo["medico_id"], corpo["paciente_id"], corpo["status"], corpo["origem"]) == (
        agenda["medico"],
        agenda["paciente"],
        "agendado",
        "recepcao",
    )
    depois = registro(agendado)
    assert (depois[0], depois[1], depois[5], depois[6]) == (antes[0], antes[1], antes[5], antes[6])
    assert consultar("SELECT count(*) FROM appointments") == 1

def test_o_fim_sai_da_duracao_atual_do_medico(
    agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient
) -> None:
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET duracao_consulta_min = 60 WHERE id = :id"), {"id": agenda["medico"]})

    resposta = reagendar(cliente_recepcionista, agendado, local(14, 0))

    assert datetime.fromisoformat(resposta.json()["fim"]) == local(15, 0)

def test_confirmado_volta_a_agendado_no_horario_novo(
    agendado: int, cliente_recepcionista: TestClient
) -> None:
    cliente_recepcionista.patch(f"/appointments/{agendado}/status", json={"status": "confirmado"})

    resposta = reagendar(cliente_recepcionista, agendado, local(11, 0))

    assert (resposta.status_code, resposta.json()["status"]) == (200, "agendado")
    assert registro(agendado)[4] == "agendado"

@pytest.mark.parametrize("status", ["cancelado", "faltou", "realizado"])
def test_so_agendado_ou_confirmado_e_reagendado(
    agenda: dict[str, int], cliente_recepcionista: TestClient, status: str
) -> None:
    encerrado = inserir(agenda["medico"], agenda["paciente"], local(8, 0), status)
    antes = registro(encerrado)

    resposta = reagendar(cliente_recepcionista, encerrado, local(11, 0))

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_REAGENDAMENTO_SO_ATIVO})
    assert registro(encerrado) == antes

def test_agendamento_que_ja_terminou_nao_e_reagendado(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    terminado = inserir(agenda["medico"], agenda["paciente"], local(8, 0))
    antes = registro(terminado)

    resposta = reagendar(cliente_recepcionista, terminado, local(11, 0))

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_REAGENDAMENTO_DEPOIS_DO_FIM})
    assert registro(terminado) == antes

def test_agendamento_em_andamento_ainda_e_reagendado(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    em_andamento = inserir(agenda["medico"], agenda["paciente"], local(9, 0))

    resposta = reagendar(cliente_recepcionista, em_andamento, local(11, 0))

    assert resposta.status_code == 200
    assert registro(em_andamento)[2] == local(11, 0)

def test_recepcao_reagenda_para_daqui_a_pouco_sem_a_antecedencia_do_portal(
    agendado: int, cliente_recepcionista: TestClient
) -> None:
    resposta = reagendar(cliente_recepcionista, agendado, local(9, 30))

    assert resposta.status_code == 200
    assert registro(agendado)[2] == local(9, 30)

def test_mesmo_horario_responde_400_sem_gravar(agendado: int, cliente_recepcionista: TestClient) -> None:
    antes = registro(agendado)

    resposta = reagendar(cliente_recepcionista, agendado, local(10, 0))

    assert (resposta.status_code, resposta.json()) == (400, {"detail": MENSAGEM_MESMO_HORARIO})
    assert registro(agendado) == antes

@pytest.mark.parametrize(
    "novo_inicio",
    [
        local(8, 30),
        local(12, 30),
        local(10, 10),
        local(10, 0, SEGUNDA + timedelta(days=1)),
        local(10, 0, SEGUNDA + timedelta(days=35)),
    ],
    ids=["ja-passou", "fora-da-grade", "fora-do-passo", "dia-sem-agenda", "alem-do-prazo"],
)
def test_novo_horario_fora_da_grade_ou_do_prazo_e_recusado_como_na_criacao(
    agendado: int, cliente_recepcionista: TestClient, novo_inicio: datetime
) -> None:
    antes = registro(agendado)

    resposta = reagendar(cliente_recepcionista, agendado, novo_inicio)

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_HORARIO_INDISPONIVEL})
    assert registro(agendado) == antes

def test_horario_ocupado_do_medico_responde_409_como_na_criacao(
    agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient
) -> None:
    agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(11, 0))
    antes = registro(agendado)

    resposta = reagendar(cliente_recepcionista, agendado, local(11, 0))

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_HORARIO_OCUPADO})
    assert registro(agendado) == antes

def test_horario_cancelado_do_medico_fica_livre_para_o_reagendamento(
    agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient
) -> None:
    inserir(agenda["medico"], agenda["outro_paciente"], local(11, 0), "cancelado")

    resposta = reagendar(cliente_recepcionista, agendado, local(11, 0))

    assert resposta.status_code == 200

def test_paciente_ja_agendado_no_horario_novo_responde_409(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    # o paciente e o médico do agendamento com ids diferentes: com ids iguais, conferir o médico no lugar do paciente passaria
    assert agenda["outro_paciente"] != agenda["medico"]
    agendamento = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 0)).json()["id"]
    agendar(cliente_recepcionista, agenda["outro_medico"], agenda["outro_paciente"], local(11, 0))
    antes = registro(agendamento)

    resposta = reagendar(cliente_recepcionista, agendamento, local(11, 0))

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_PACIENTE_JA_AGENDADO})
    assert registro(agendamento) == antes

def test_o_horario_antigo_fica_livre_depois_de_reagendar(
    agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient
) -> None:
    reagendar(cliente_recepcionista, agendado, local(11, 0))

    livres = cliente_recepcionista.get(f"/doctors/{agenda['medico']}/free-slots", params={"data": SEGUNDA.isoformat()})
    no_antigo = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 0))

    inicios = [datetime.fromisoformat(slot["inicio"]) for slot in livres.json()]
    assert local(10, 0) in inicios
    assert local(11, 0) not in inicios
    assert no_antigo.status_code == 201

def test_medico_inativado_depois_de_agendar_responde_409(
    agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient
) -> None:
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET is_active = false WHERE id = :id"), {"id": agenda["medico"]})
    antes = registro(agendado)

    resposta = reagendar(cliente_recepcionista, agendado, local(11, 0))

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_MEDICO_INATIVO})
    assert registro(agendado) == antes

@pytest.mark.parametrize("campo", ["medico_id", "paciente_id"])
def test_medico_e_paciente_nao_mudam_por_aqui(
    agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient, campo: str
) -> None:
    outro = {"medico_id": agenda["outro_medico"], "paciente_id": agenda["outro_paciente"]}[campo]
    antes = registro(agendado)

    resposta = reagendar(cliente_recepcionista, agendado, local(11, 0), **{campo: outro})

    assert resposta.status_code == 422
    assert [(erro["loc"], erro["type"]) for erro in resposta.json()["detail"]] == [(["body", campo], "extra_forbidden")]
    assert all("input" not in erro for erro in resposta.json()["detail"])
    assert registro(agendado) == antes

@pytest.mark.parametrize(
    "corpo",
    [{}, {"inicio": "2026-11-02T11:00:00"}, {"inicio": "amanha"}],
    ids=["sem-inicio", "sem-fuso", "invalido"],
)
def test_corpo_fora_do_contrato_responde_422(
    agendado: int, cliente_recepcionista: TestClient, corpo: dict[str, str]
) -> None:
    antes = registro(agendado)

    resposta = cliente_recepcionista.patch(f"/appointments/{agendado}/horario", json=corpo)

    assert resposta.status_code == 422
    assert registro(agendado) == antes

def test_recepcao_le_um_agendamento_pelo_id(
    agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient
) -> None:
    resposta = cliente_recepcionista.get(f"/appointments/{agendado}")
    corpo = resposta.json()

    assert resposta.status_code == 200
    assert set(corpo) == CHAVES_DA_RESPOSTA
    assert (corpo["id"], corpo["paciente_nome"], corpo["medico_id"]) == (agendado, "Paciente da Agenda", agenda["medico"])
    assert datetime.fromisoformat(corpo["inicio"]) == local(10, 0)

@pytest.mark.parametrize(
    ("metodo", "path"),
    [("GET", "/appointments/999999"), ("PATCH", "/appointments/999999/horario")],
    ids=["leitura", "reagendamento"],
)
def test_agendamento_inexistente_responde_404(
    agenda: dict[str, int], cliente_recepcionista: TestClient, metodo: str, path: str
) -> None:
    resposta = cliente_recepcionista.request(metodo, path, json={"inicio": local(11, 0).isoformat()})

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO})

@pytest.mark.parametrize("papel", ["medico", "paciente", "admin"])
@pytest.mark.parametrize(
    ("metodo", "sufixo"), [("GET", ""), ("PATCH", "/horario")], ids=["leitura", "reagendamento"]
)
def test_so_a_recepcao_le_e_reagenda(
    request: pytest.FixtureRequest,
    agenda: dict[str, int],
    agendado: int,
    papel: str,
    metodo: str,
    sufixo: str,
) -> None:
    cliente: TestClient = request.getfixturevalue(f"cliente_{papel}")
    if papel == "paciente":
        vincular_conta_do_paciente(agenda["paciente"])
    antes = registro(agendado)

    resposta = cliente.request(metodo, f"/appointments/{agendado}{sufixo}", json={"inicio": local(11, 0).isoformat()})

    assert (resposta.status_code, resposta.json()) == (403, CORPO_403)
    assert registro(agendado) == antes

def test_indice_do_banco_segura_o_reagendamento_que_passou_pela_checagem(
    monkeypatch: pytest.MonkeyPatch, agenda: dict[str, int], agendado: int, cliente_recepcionista: TestClient
) -> None:
    agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(11, 0))
    monkeypatch.setattr(AppointmentRepository, "existe_ativo_do_medico", lambda *args: False)
    antes = registro(agendado)

    resposta = reagendar(cliente_recepcionista, agendado, local(11, 0))

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_HORARIO_OCUPADO})
    assert registro(agendado) == antes

def test_dois_reagendamentos_simultaneos_para_o_mesmo_horario_um_entra_e_o_outro_recebe_409(
    monkeypatch: pytest.MonkeyPatch, agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    primeiro = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]
    segundo = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 30)).json()["id"]
    # os dois passam pela checagem antes de qualquer um gravar: sem o índice, os dois entrariam
    juntos = threading.Barrier(2, timeout=ESPERA_MAXIMA)
    checagem_real = AppointmentRepository.existe_ativo_do_medico

    def checar_e_esperar_o_outro(self: AppointmentRepository, *args: Any) -> bool:
        resultado = checagem_real(self, *args)
        juntos.wait()
        return resultado

    monkeypatch.setattr(AppointmentRepository, "existe_ativo_do_medico", checar_e_esperar_o_outro)
    recepcao = CurrentUser(id=agenda["recepcao"], name="Recepção", email="r@teste.com", role=Papel.RECEPCIONISTA)

    def tentar(agendamento: int) -> str:
        with SessionLocal() as db:
            try:
                AppointmentService(db).reagendar(agendamento, AppointmentReschedule(inicio=local(11, 0)), recepcao)
                return "reagendado"
            except BusinessRuleError as erro:
                return str(erro)

    with ThreadPoolExecutor(max_workers=2) as executor:
        tentativas = [executor.submit(tentar, agendamento) for agendamento in (primeiro, segundo)]
        resultados = sorted(tentativa.result(timeout=ESPERA_MAXIMA) for tentativa in tentativas)

    assert resultados == sorted(["reagendado", MENSAGEM_HORARIO_OCUPADO])
    assert consultar(
        "SELECT count(*) FROM appointments WHERE inicio = :inicio AND status IN ('agendado', 'confirmado')",
        inicio=local(11, 0),
    ) == 1
    assert consultar("SELECT count(*) FROM appointments") == 2
