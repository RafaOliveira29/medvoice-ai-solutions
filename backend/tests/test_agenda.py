import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta
from typing import Any, Optional
from zoneinfo import ZoneInfo
import httpx
import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.main import app
from app.exceptions import BusinessRuleError
from app.models.enums import Papel
from app.repositories.appointment import AppointmentRepository
from app.schemas.appointment import AppointmentCreate
from app.schemas.auth import CurrentUser
from app.services import appointment as appointment_service
from app.services.appointment import (
    MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO,
    MENSAGEM_CANCELAMENTO_DEPOIS_DO_INICIO,
    MENSAGEM_FALTA_ANTES_DO_FIM,
    MENSAGEM_HORARIO_INDISPONIVEL,
    MENSAGEM_HORARIO_OCUPADO,
    MENSAGEM_PACIENTE_JA_AGENDADO,
    MENSAGEM_PERIODO_INVALIDO,
    MENSAGEM_REALIZADO_PELA_CONSULTA,
    MENSAGEM_TRANSICAO_INVALIDA,
    AppointmentService,
)
from app.services.policies import MENSAGEM_AGENDA_DE_OUTRO_MEDICO, MENSAGEM_SEM_PRONTUARIO
from tests.conftest import vincular_conta_do_paciente

FUSO = ZoneInfo("America/Sao_Paulo")
SEGUNDA = date(2026, 11, 2)
AGORA = datetime.combine(SEGUNDA, time(9, 10), tzinfo=FUSO)
ESPERA_MAXIMA = 30

def local(hora: int, minuto: int = 0, dia: date = SEGUNDA) -> datetime:
    return datetime.combine(dia, time(hora, minuto), tzinfo=FUSO)

def consultar(comando_sql: str, **parametros: object) -> Any:
    with engine.connect() as conexao:
        return conexao.execute(text(comando_sql), parametros).scalar_one_or_none()

def id_da_conta(email_inicio: str) -> int:
    return consultar("SELECT id FROM users WHERE email LIKE :email", email=f"{email_inicio}%")

def abrir_agenda_de_segunda(medico_id: int) -> None:
    with engine.begin() as conexao:
        for inicio, fim in ((time(8, 0), time(12, 0)), (time(14, 0), time(18, 0))):
            conexao.execute(
                text(
                    "INSERT INTO doctor_schedules (medico_id, dia_semana, hora_inicio, hora_fim) "
                    "VALUES (:medico, 0, :inicio, :fim)"
                ),
                {"medico": medico_id, "inicio": inicio, "fim": fim},
            )

def cadastrar_paciente(cliente: TestClient, nome: str, email: str) -> int:
    return cliente.post("/patients/", json={"name": nome, "email": email}).json()["id"]

def agendar(cliente: TestClient, medico_id: int, paciente_id: int, inicio: datetime) -> httpx.Response:
    return cliente.post(
        "/appointments", json={"medico_id": medico_id, "paciente_id": paciente_id, "inicio": inicio.isoformat()}
    )

def agendar_pelo_portal(cliente: TestClient, medico_id: int, inicio: datetime) -> httpx.Response:
    return cliente.post("/me/appointments", json={"medico_id": medico_id, "inicio": inicio.isoformat()})

def periodo(dia_inicio: date = SEGUNDA, dia_fim: date = SEGUNDA, medico_id: Optional[int] = None) -> dict[str, str]:
    parametros = {"data_inicio": dia_inicio.isoformat(), "data_fim": dia_fim.isoformat()}
    if medico_id is not None:
        parametros["medico_id"] = str(medico_id)
    return parametros

@pytest.fixture
def agenda(
    monkeypatch: pytest.MonkeyPatch,
    cliente_medico: TestClient,
    cliente_outro_medico: TestClient,
    cliente_recepcionista: TestClient,
) -> dict[str, int]:
    monkeypatch.setattr(appointment_service, "agora", lambda: AGORA)
    medico, outro_medico = id_da_conta("medico.da.suite"), id_da_conta("medico.outro")
    abrir_agenda_de_segunda(medico)
    abrir_agenda_de_segunda(outro_medico)
    return {
        "medico": medico,
        "outro_medico": outro_medico,
        "recepcao": id_da_conta("recepcionista.da.suite"),
        "paciente": cadastrar_paciente(cliente_recepcionista, "Paciente da Agenda", "agenda@teste.com"),
        "outro_paciente": cadastrar_paciente(cliente_recepcionista, "Outro Paciente", "outro@teste.com"),
    }

def test_recepcao_agenda_com_o_fim_pela_duracao_do_medico(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    resposta = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0))
    corpo = resposta.json()

    assert resposta.status_code == 201
    assert datetime.fromisoformat(corpo["inicio"]) == local(10, 0)
    assert datetime.fromisoformat(corpo["fim"]) == local(10, 30)
    assert (corpo["status"], corpo["origem"], corpo["consultation_id"]) == ("agendado", "recepcao", None)
    assert (corpo["medico_id"], corpo["medico_nome"], corpo["medico_especialidade"], corpo["medico_especialidade_nome"]) == (
        agenda["medico"],
        "Conta medico da suíte",
        "clinica_geral",
        "Clínica geral",
    )
    assert (corpo["paciente_id"], corpo["paciente_nome"]) == (agenda["paciente"], "Paciente da Agenda")
    assert consultar("SELECT criado_por_user_id FROM appointments WHERE id = :id", id=corpo["id"]) == agenda["recepcao"]

def test_horario_ja_ocupado_responde_409_legivel(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0))

    resposta = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 0))

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_HORARIO_OCUPADO})

def test_paciente_com_outro_medico_no_mesmo_horario_responde_409(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0))

    resposta = agendar(cliente_recepcionista, agenda["outro_medico"], agenda["paciente"], local(10, 0))

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_PACIENTE_JA_AGENDADO})

@pytest.mark.parametrize(
    "inicio",
    [
        local(10, 15),
        local(9, 0),
        local(12, 0),
        local(10, 0, SEGUNDA + timedelta(days=35)),
        local(10, 0, SEGUNDA + timedelta(days=1)),
    ],
    ids=["fora_da_grade", "ja_comecou", "almoco", "alem_do_maximo", "dia_sem_janela"],
)
def test_horario_fora_da_grade_ou_do_prazo_responde_409(
    agenda: dict[str, int], cliente_recepcionista: TestClient, inicio: datetime
) -> None:
    resposta = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], inicio)

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_HORARIO_INDISPONIVEL})

def test_recepcao_encaixa_daqui_a_pouco_e_o_paciente_precisa_da_antecedencia(
    agenda: dict[str, int], cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    vincular_conta_do_paciente(agenda["outro_paciente"])

    pela_recepcao = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(9, 30))
    pelo_paciente_cedo = agendar_pelo_portal(cliente_paciente, agenda["medico"], local(10, 0))
    pelo_paciente_com_antecedencia = agendar_pelo_portal(cliente_paciente, agenda["medico"], local(10, 30))

    assert pela_recepcao.status_code == 201
    assert pelo_paciente_cedo.status_code == 409
    assert pelo_paciente_cedo.json() == {"detail": MENSAGEM_HORARIO_INDISPONIVEL}
    assert pelo_paciente_com_antecedencia.status_code == 201
    assert pelo_paciente_com_antecedencia.json()["origem"] == "paciente"
    assert pelo_paciente_com_antecedencia.json()["paciente_id"] == agenda["outro_paciente"]

def test_inicio_sem_fuso_e_recusado_pela_validacao(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    resposta = cliente_recepcionista.post(
        "/appointments",
        json={"medico_id": agenda["medico"], "paciente_id": agenda["paciente"], "inicio": "2026-11-02T10:00:00"},
    )

    assert resposta.status_code == 422

def test_medico_inexistente_inativo_ou_que_nao_e_medico_responde_404(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE users SET is_active = false WHERE id = :id"), {"id": agenda["outro_medico"]})

    respostas = [
        agendar(cliente_recepcionista, medico, agenda["paciente"], local(10, 0)).status_code
        for medico in (999999, agenda["outro_medico"], agenda["recepcao"])
    ]
    sem_paciente = agendar(cliente_recepcionista, agenda["medico"], 999999, local(10, 0))

    assert respostas == [404, 404, 404]
    assert sem_paciente.status_code == 404

def test_indice_do_banco_segura_o_segundo_pedido_que_passou_pela_checagem(
    monkeypatch: pytest.MonkeyPatch, agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    monkeypatch.setattr(AppointmentRepository, "existe_ativo_do_medico", lambda *args: False)

    primeiro = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0))
    segundo = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 0))
    depois = cliente_recepcionista.get("/appointments", params=periodo())

    assert primeiro.status_code == 201
    assert (segundo.status_code, segundo.json()) == (409, {"detail": MENSAGEM_HORARIO_OCUPADO})
    assert len(depois.json()) == 1

def test_dois_pedidos_simultaneos_no_mesmo_horario_um_entra_e_o_outro_recebe_409(
    monkeypatch: pytest.MonkeyPatch, agenda: dict[str, int]
) -> None:
    # os dois passam pela checagem antes de qualquer um gravar: sem o índice, os dois entrariam
    juntos = threading.Barrier(2, timeout=ESPERA_MAXIMA)
    checagem_real = AppointmentRepository.existe_ativo_do_medico

    def checar_e_esperar_o_outro(self: AppointmentRepository, *args: Any) -> bool:
        resultado = checagem_real(self, *args)
        juntos.wait()
        return resultado

    monkeypatch.setattr(AppointmentRepository, "existe_ativo_do_medico", checar_e_esperar_o_outro)
    recepcao = CurrentUser(id=agenda["recepcao"], name="Recepção", email="r@teste.com", role=Papel.RECEPCIONISTA)

    def tentar(paciente_id: int) -> str:
        with SessionLocal() as db:
            try:
                AppointmentService(db).agendar_pela_recepcao(
                    AppointmentCreate(medico_id=agenda["medico"], paciente_id=paciente_id, inicio=local(10, 0)),
                    recepcao,
                )
                return "agendado"
            except BusinessRuleError as erro:
                return str(erro)

    with ThreadPoolExecutor(max_workers=2) as executor:
        tentativas = [executor.submit(tentar, paciente) for paciente in (agenda["paciente"], agenda["outro_paciente"])]
        resultados = sorted(tentativa.result(timeout=ESPERA_MAXIMA) for tentativa in tentativas)

    assert resultados == sorted(["agendado", MENSAGEM_HORARIO_OCUPADO])
    assert consultar("SELECT count(*) FROM appointments") == 1

def test_medico_ve_so_a_propria_agenda_e_pedir_a_de_outro_e_403(
    agenda: dict[str, int], cliente_medico: TestClient, cliente_recepcionista: TestClient
) -> None:
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0))
    agendar(cliente_recepcionista, agenda["outro_medico"], agenda["outro_paciente"], local(10, 0))

    sem_filtro = cliente_medico.get("/appointments", params=periodo())
    com_o_proprio = cliente_medico.get("/appointments", params=periodo(medico_id=agenda["medico"]))
    com_o_de_outro = cliente_medico.get("/appointments", params=periodo(medico_id=agenda["outro_medico"]))

    assert [item["medico_id"] for item in sem_filtro.json()] == [agenda["medico"]]
    assert [item["medico_id"] for item in com_o_proprio.json()] == [agenda["medico"]]
    assert (com_o_de_outro.status_code, com_o_de_outro.json()) == (403, {"detail": MENSAGEM_AGENDA_DE_OUTRO_MEDICO})

def test_recepcao_ve_a_clinica_inteira_e_filtra_por_medico(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0))
    agendar(cliente_recepcionista, agenda["outro_medico"], agenda["outro_paciente"], local(10, 0))
    agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(14, 0))

    todos = cliente_recepcionista.get("/appointments", params=periodo())
    filtrados = cliente_recepcionista.get("/appointments", params=periodo(medico_id=agenda["outro_medico"]))

    assert len(todos.json()) == 3
    inicios = [datetime.fromisoformat(item["inicio"]) for item in todos.json()]
    assert inicios == [local(10, 0), local(10, 0), local(14, 0)]
    assert [item["medico_id"] for item in filtrados.json()] == [agenda["outro_medico"]]

def test_paciente_ve_pelo_portal_so_os_proprios_agendamentos(
    agenda: dict[str, int], cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    vincular_conta_do_paciente(agenda["paciente"])
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0))
    agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 30))

    resposta = cliente_paciente.get("/me/appointments", params=periodo())

    assert [item["paciente_id"] for item in resposta.json()] == [agenda["paciente"]]

def test_paciente_sem_ficha_recebe_403_no_portal(agenda: dict[str, int], cliente_paciente: TestClient) -> None:
    leitura = cliente_paciente.get("/me/appointments", params=periodo())
    agendamento = agendar_pelo_portal(cliente_paciente, agenda["medico"], local(10, 30))

    assert (leitura.status_code, leitura.json()) == (403, {"detail": MENSAGEM_SEM_PRONTUARIO})
    assert agendamento.status_code == 403

@pytest.mark.parametrize(
    ("dia_inicio", "dia_fim"),
    [(SEGUNDA, SEGUNDA + timedelta(days=31)), (SEGUNDA, SEGUNDA - timedelta(days=1))],
    ids=["trinta_e_dois_dias", "fim_antes_do_inicio"],
)
def test_periodo_invalido_responde_400(
    agenda: dict[str, int], cliente_recepcionista: TestClient, dia_inicio: date, dia_fim: date
) -> None:
    resposta = cliente_recepcionista.get("/appointments", params=periodo(dia_inicio, dia_fim))

    assert (resposta.status_code, resposta.json()) == (400, {"detail": MENSAGEM_PERIODO_INVALIDO})

def test_portal_recusa_periodo_de_trinta_e_dois_dias(agenda: dict[str, int], cliente_paciente: TestClient) -> None:
    vincular_conta_do_paciente(agenda["paciente"])

    resposta = cliente_paciente.get("/me/appointments", params=periodo(SEGUNDA, SEGUNDA + timedelta(days=31)))

    assert (resposta.status_code, resposta.json()) == (400, {"detail": MENSAGEM_PERIODO_INVALIDO})

def test_periodo_de_trinta_e_um_dias_cobre_o_mes_ate_o_ultimo_dia(
    agenda: dict[str, int], cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    vincular_conta_do_paciente(agenda["paciente"])
    primeiro_dia, ultimo_dia = SEGUNDA - timedelta(days=2), SEGUNDA + timedelta(days=28)
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0))
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(8, 0, ultimo_dia))
    esperado = [local(10, 0), local(8, 0, ultimo_dia)]

    equipe = cliente_recepcionista.get("/appointments", params=periodo(primeiro_dia, ultimo_dia))
    portal = cliente_paciente.get("/me/appointments", params=periodo(primeiro_dia, ultimo_dia))

    assert equipe.status_code == portal.status_code == 200
    assert [datetime.fromisoformat(item["inicio"]) for item in equipe.json()] == esperado
    assert [datetime.fromisoformat(item["inicio"]) for item in portal.json()] == esperado

def test_periodo_de_sete_dias_inclui_o_ultimo_dia_local(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    proxima_segunda = SEGUNDA + timedelta(days=7)
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(17, 30))
    agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(8, 0, proxima_segunda))

    semana = cliente_recepcionista.get("/appointments", params=periodo(SEGUNDA, SEGUNDA + timedelta(days=6)))
    seguinte = cliente_recepcionista.get("/appointments", params=periodo(proxima_segunda, proxima_segunda))

    assert semana.status_code == 200
    assert [datetime.fromisoformat(item["inicio"]) for item in semana.json()] == [local(17, 30)]
    assert [datetime.fromisoformat(item["inicio"]) for item in seguinte.json()] == [local(8, 0, proxima_segunda)]

def agendamento_que_ja_passou(agenda: dict[str, int], paciente: str, inicio: datetime) -> int:
    with engine.begin() as conexao:
        return conexao.execute(
            text(
                "INSERT INTO appointments (medico_id, paciente_id, inicio, fim, origem, criado_por_user_id) "
                "VALUES (:medico, :paciente, :inicio, :fim, 'recepcao', :recepcao) RETURNING id"
            ),
            {
                "medico": agenda["medico"],
                "paciente": agenda[paciente],
                "inicio": inicio,
                "fim": inicio + timedelta(minutes=30),
                "recepcao": agenda["recepcao"],
            },
        ).scalar_one()

def mudar(cliente: TestClient, caminho: str, status: str) -> httpx.Response:
    return cliente.patch(caminho, json={"status": status})

def test_recepcao_confirma_a_presenca_e_depois_cancela_registrando_quem_e_quando(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    agendamento = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]

    confirmado = mudar(cliente_recepcionista, f"/appointments/{agendamento}/status", "confirmado")
    cancelado = mudar(cliente_recepcionista, f"/appointments/{agendamento}/status", "cancelado")
    registro = consultar(
        "SELECT cancelado_por_user_id FROM appointments WHERE id = :id AND cancelado_em = :quando",
        id=agendamento,
        quando=AGORA,
    )

    assert (confirmado.status_code, confirmado.json()["status"]) == (200, "confirmado")
    assert (cancelado.status_code, cancelado.json()["status"]) == (200, "cancelado")
    assert registro == agenda["recepcao"]

def test_horario_cancelado_volta_a_ser_agendavel(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    agendamento = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]
    mudar(cliente_recepcionista, f"/appointments/{agendamento}/status", "cancelado")

    de_novo = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 0))

    assert de_novo.status_code == 201

def test_falta_antes_do_fim_do_horario_responde_400(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    agendamento = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]

    resposta = mudar(cliente_recepcionista, f"/appointments/{agendamento}/status", "faltou")

    assert (resposta.status_code, resposta.json()) == (400, {"detail": MENSAGEM_FALTA_ANTES_DO_FIM})

def test_falta_depois_do_fim_do_horario_e_registrada(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    agendamento = agendamento_que_ja_passou(agenda, "paciente", local(8, 0))

    resposta = mudar(cliente_recepcionista, f"/appointments/{agendamento}/status", "faltou")

    assert (resposta.status_code, resposta.json()["status"]) == (200, "faltou")

def test_realizado_pela_mudanca_de_status_responde_409(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    agendamento = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]

    resposta = mudar(cliente_recepcionista, f"/appointments/{agendamento}/status", "realizado")

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_REALIZADO_PELA_CONSULTA})

def test_confirmado_nao_vira_falta(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    agendamento = agendamento_que_ja_passou(agenda, "paciente", local(8, 0))
    mudar(cliente_recepcionista, f"/appointments/{agendamento}/status", "confirmado")

    resposta = mudar(cliente_recepcionista, f"/appointments/{agendamento}/status", "faltou")

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_TRANSICAO_INVALIDA})

def test_agendamento_inexistente_responde_404(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    resposta = mudar(cliente_recepcionista, "/appointments/999999/status", "confirmado")

    assert (resposta.status_code, resposta.json()) == (404, {"detail": MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO})

def test_medico_nao_muda_status_pela_rota_da_recepcao(
    agenda: dict[str, int], cliente_medico: TestClient, cliente_recepcionista: TestClient
) -> None:
    agendamento = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]

    resposta = mudar(cliente_medico, f"/appointments/{agendamento}/status", "confirmado")

    assert resposta.status_code == 403

def test_paciente_cancela_o_proprio_e_o_de_outro_responde_igual_ao_inexistente(
    agenda: dict[str, int], cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    vincular_conta_do_paciente(agenda["paciente"])
    proprio = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]
    de_outro = agendar(cliente_recepcionista, agenda["medico"], agenda["outro_paciente"], local(10, 30)).json()["id"]

    cancelado = mudar(cliente_paciente, f"/me/appointments/{proprio}/status", "cancelado")
    alheio = mudar(cliente_paciente, f"/me/appointments/{de_outro}/status", "cancelado")
    inexistente = mudar(cliente_paciente, "/me/appointments/999999/status", "cancelado")
    paciente_da_sessao = consultar("SELECT id FROM users WHERE role = 'paciente'")

    assert (cancelado.status_code, cancelado.json()["status"]) == (200, "cancelado")
    assert consultar("SELECT cancelado_por_user_id FROM appointments WHERE id = :id", id=proprio) == paciente_da_sessao
    assert (alheio.status_code, alheio.json()) == (404, {"detail": MENSAGEM_AGENDAMENTO_NAO_ENCONTRADO})
    assert alheio.json() == inexistente.json()
    assert consultar("SELECT status FROM appointments WHERE id = :id", id=de_outro) == "agendado"

def test_paciente_nao_confirma_a_propria_presenca(
    agenda: dict[str, int], cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    vincular_conta_do_paciente(agenda["paciente"])
    proprio = agendar(cliente_recepcionista, agenda["medico"], agenda["paciente"], local(10, 0)).json()["id"]

    resposta = mudar(cliente_paciente, f"/me/appointments/{proprio}/status", "confirmado")

    assert resposta.status_code == 403

def test_paciente_nao_cancela_o_que_ja_comecou(agenda: dict[str, int], cliente_paciente: TestClient) -> None:
    vincular_conta_do_paciente(agenda["paciente"])
    comecou = agendamento_que_ja_passou(agenda, "paciente", local(9, 0))

    resposta = mudar(cliente_paciente, f"/me/appointments/{comecou}/status", "cancelado")

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_CANCELAMENTO_DEPOIS_DO_INICIO})

def test_nao_existe_rota_que_apaga_agendamento() -> None:
    apagam = [
        rota.path
        for rota in app.routes
        if isinstance(rota, APIRoute)
        and rota.path.startswith(("/appointments", "/me/appointments"))
        and "DELETE" in rota.methods
    ]

    assert apagam == []
