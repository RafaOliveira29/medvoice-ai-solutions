from datetime import date, datetime, time, timedelta
from typing import Any
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.config import settings
from app.database import engine
from app.exceptions import NotFoundError
from app.services import appointment as appointment_service
from app.services.appointment import MENSAGEM_MEDICO_NAO_ENCONTRADO
from tests.conftest import vincular_conta_do_paciente
from tests.test_agenda import FUSO, SEGUNDA, agenda, agendar, id_da_conta, local

TERCA = SEGUNDA + timedelta(days=1)
DOMINGO = SEGUNDA - timedelta(days=1)
PRAZO_DE_TESTE = 7

def abrir_janela(medico_id: int, dia_semana: int, inicio: time, fim: time) -> None:
    with engine.begin() as conexao:
        conexao.execute(
            text(
                "INSERT INTO doctor_schedules (medico_id, dia_semana, hora_inicio, hora_fim) "
                "VALUES (:medico, :dia, :inicio, :fim)"
            ),
            {"medico": medico_id, "dia": dia_semana, "inicio": inicio, "fim": fim},
        )

def pedir(cliente: TestClient, medico_id: int, dia: date = SEGUNDA) -> httpx.Response:
    return cliente.get(f"/doctors/{medico_id}/free-slots", params={"data": dia.isoformat()})

def horas(resposta: httpx.Response) -> list[str]:
    return [datetime.fromisoformat(slot["inicio"]).astimezone(FUSO).strftime("%H:%M") for slot in resposta.json()]

def meia_em_meia_hora(primeira: time, ultima: time) -> list[str]:
    momento, fim = datetime.combine(SEGUNDA, primeira), datetime.combine(SEGUNDA, ultima)
    grade = []
    while momento <= fim:
        grade.append(momento.strftime("%H:%M"))
        momento += timedelta(minutes=30)
    return grade

def fixar_agora(monkeypatch: pytest.MonkeyPatch, momento: datetime) -> None:
    monkeypatch.setattr(appointment_service, "agora", lambda: momento)

@pytest.fixture
def paciente_logado(agenda: dict[str, int], cliente_paciente: TestClient) -> TestClient:
    vincular_conta_do_paciente(agenda["paciente"])
    return cliente_paciente

@pytest.mark.parametrize("cliente", ["cliente_medico", "cliente_recepcionista", "cliente_paciente"])
def test_o_corpo_so_traz_inicio_e_fim_mesmo_com_o_dia_ocupado(
    agenda: dict[str, int], cliente_recepcionista: TestClient, cliente: str, request: pytest.FixtureRequest
) -> None:
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(11, 0))

    resposta = pedir(request.getfixturevalue(cliente), agenda["medico"])

    assert resposta.status_code == 200
    assert resposta.json()
    assert {frozenset(slot) for slot in resposta.json()} == {frozenset({"inicio", "fim"})}
    for proibido in ("paciente", "Paciente da Agenda", "status", "agendado", "agenda@teste.com"):
        assert proibido not in resposta.text

def test_a_recepcao_ve_a_grade_que_ainda_nao_comecou(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    resposta = pedir(cliente_recepcionista, agenda["medico"])

    assert horas(resposta) == meia_em_meia_hora(time(9, 30), time(11, 30)) + meia_em_meia_hora(time(14, 0), time(17, 30))

def test_o_medico_tambem_nao_tem_antecedencia(agenda: dict[str, int], cliente_medico: TestClient) -> None:
    assert horas(pedir(cliente_medico, agenda["medico"]))[0] == "09:30"

def test_o_paciente_tem_a_antecedencia_minima(agenda: dict[str, int], paciente_logado: TestClient) -> None:
    resposta = pedir(paciente_logado, agenda["medico"])

    assert horas(resposta)[0] == "10:30"

def test_slot_agendado_some_e_o_cancelado_volta(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    agendamento = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(11, 0)).json()["id"]

    agendado = horas(pedir(cliente_recepcionista, agenda["medico"]))
    cliente_recepcionista.patch(f"/appointments/{agendamento}/status", json={"status": "confirmado"})
    confirmado = horas(pedir(cliente_recepcionista, agenda["medico"]))
    cliente_recepcionista.patch(f"/appointments/{agendamento}/status", json={"status": "cancelado"})
    cancelado = horas(pedir(cliente_recepcionista, agenda["medico"]))

    assert "11:00" not in agendado
    assert "11:00" not in confirmado
    assert "11:00" in cancelado

def test_o_agendamento_de_um_medico_nao_ocupa_o_outro(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(11, 0))

    assert "11:00" in horas(pedir(cliente_recepcionista, agenda["outro_medico"]))

def test_ocupado_no_fim_da_noite_cai_no_dia_local_e_nao_no_utc(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    abrir_janela(agenda["medico"], SEGUNDA.weekday(), time(21, 0), time(23, 0))

    criado = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(22, 0))
    resposta = horas(pedir(cliente_recepcionista, agenda["medico"]))

    assert criado.status_code == 201
    assert "21:30" in resposta
    assert "22:00" not in resposta

def test_horario_das_14h30_volta_como_14h30_e_a_resposta_tem_fuso(
    agenda: dict[str, int], paciente_logado: TestClient
) -> None:
    slot = next(
        slot
        for slot in pedir(paciente_logado, agenda["medico"]).json()
        if datetime.fromisoformat(slot["inicio"]) == local(14, 30)
    )

    criado = paciente_logado.post("/me/appointments", json={"medico_id": agenda["medico"], "inicio": slot["inicio"]})
    lido = paciente_logado.get(
        "/me/appointments", params={"data_inicio": SEGUNDA.isoformat(), "data_fim": SEGUNDA.isoformat()}
    ).json()[0]

    assert criado.status_code == 201
    assert datetime.fromisoformat(slot["inicio"]).utcoffset() == timedelta(0)
    assert datetime.fromisoformat(slot["fim"]) == local(15, 0)
    assert datetime.fromisoformat(lido["inicio"]).astimezone(FUSO).strftime("%H:%M") == "14:30"

def test_todo_horario_oferecido_ao_paciente_e_aceito_no_agendamento(
    agenda: dict[str, int], paciente_logado: TestClient
) -> None:
    oferecidos = pedir(paciente_logado, agenda["medico"]).json()

    respostas = [
        paciente_logado.post("/me/appointments", json={"medico_id": agenda["medico"], "inicio": slot["inicio"]})
        for slot in oferecidos
    ]

    assert oferecidos
    assert {resposta.status_code for resposta in respostas} == {201}
    assert pedir(paciente_logado, agenda["medico"]).json() == []

def test_todo_horario_oferecido_a_recepcao_e_aceito_no_agendamento(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    oferecidos = pedir(cliente_recepcionista, agenda["medico"]).json()

    respostas = [
        cliente_recepcionista.post(
            "/appointments",
            json={"medico_id": agenda["medico"], "paciente_id": agenda["paciente"], "inicio": slot["inicio"]},
        )
        for slot in oferecidos
    ]

    assert oferecidos
    assert {resposta.status_code for resposta in respostas} == {201}
    assert pedir(cliente_recepcionista, agenda["medico"]).json() == []

def test_horario_na_antecedencia_do_paciente_nao_e_oferecido_e_o_post_recusa(
    agenda: dict[str, int], paciente_logado: TestClient
) -> None:
    resposta = paciente_logado.post(
        "/me/appointments", json={"medico_id": agenda["medico"], "inicio": local(9, 30).isoformat()}
    )

    assert "09:30" not in horas(pedir(paciente_logado, agenda["medico"]))
    assert resposta.status_code == 409

def test_dia_passado_e_alem_do_prazo_devolvem_lista_vazia_e_o_limite_entra(
    agenda: dict[str, int], cliente_recepcionista: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "AGENDA_DIAS_FUTUROS_MAX", PRAZO_DE_TESTE)
    for dia in (DOMINGO, TERCA):
        abrir_janela(agenda["medico"], dia.weekday(), time(8, 0), time(12, 0))
    limite = SEGUNDA + timedelta(days=PRAZO_DE_TESTE)

    ontem = pedir(cliente_recepcionista, agenda["medico"], DOMINGO)
    no_limite = pedir(cliente_recepcionista, agenda["medico"], limite)
    alem = pedir(cliente_recepcionista, agenda["medico"], limite + timedelta(days=1))

    assert (ontem.status_code, ontem.json()) == (200, [])
    assert no_limite.json()
    assert (alem.status_code, alem.json()) == (200, [])

def test_o_prazo_conta_do_dia_local_e_nao_do_dia_em_utc(
    agenda: dict[str, int], cliente_recepcionista: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "AGENDA_DIAS_FUTUROS_MAX", PRAZO_DE_TESTE)
    fixar_agora(monkeypatch, local(22, 30))
    abrir_janela(agenda["medico"], TERCA.weekday(), time(8, 0), time(12, 0))
    limite = SEGUNDA + timedelta(days=PRAZO_DE_TESTE)

    assert pedir(cliente_recepcionista, agenda["medico"], limite).json()
    assert pedir(cliente_recepcionista, agenda["medico"], limite + timedelta(days=1)).json() == []

def test_dia_sem_janela_devolve_lista_vazia(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    resposta = pedir(cliente_recepcionista, agenda["medico"], TERCA)

    assert (resposta.status_code, resposta.json()) == (200, [])

@pytest.mark.parametrize("dia", [SEGUNDA, DOMINGO])
def test_medico_inexistente_inativo_ou_outra_conta_responde_404_mesmo_fora_do_prazo(
    agenda: dict[str, int], paciente_logado: TestClient, dia: date
) -> None:
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET is_active = false WHERE id = :id"), {"id": agenda["outro_medico"]})
    esperado: dict[str, Any] = {"detail": str(NotFoundError(MENSAGEM_MEDICO_NAO_ENCONTRADO))}

    for medico_id in (999999, agenda["outro_medico"], agenda["recepcao"], id_da_conta("paciente.da.suite")):
        resposta = pedir(paciente_logado, medico_id, dia)

        assert (resposta.status_code, resposta.json()) == (404, esperado)

@pytest.mark.parametrize("parametros", [{}, {"data": "amanha"}, {"data": "2026-13-01"}])
def test_data_ausente_ou_invalida_responde_422(
    agenda: dict[str, int], cliente_recepcionista: TestClient, parametros: dict[str, str]
) -> None:
    resposta = cliente_recepcionista.get(f"/doctors/{agenda['medico']}/free-slots", params=parametros)

    assert resposta.status_code == 422
