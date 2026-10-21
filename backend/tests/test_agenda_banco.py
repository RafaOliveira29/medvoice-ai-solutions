from typing import Any, Optional
import pytest
from sqlalchemy import Connection, text
from sqlalchemy.exc import IntegrityError
from app.database import engine

INICIO = "2026-11-03 14:30:00+00"
FIM = "2026-11-03 15:00:00+00"

def inserir(conexao: Connection, tabela: str, **colunas: object) -> int:
    nomes = ", ".join(colunas)
    parametros = ", ".join(f":{nome}" for nome in colunas)
    return conexao.execute(
        text(f"INSERT INTO {tabela} ({nomes}) VALUES ({parametros}) RETURNING id"), colunas
    ).scalar_one()

def consultar(comando_sql: str, **parametros: object) -> Any:
    with engine.connect() as conexao:
        return conexao.execute(text(comando_sql), parametros).scalar_one_or_none()

def criar_medico(conexao: Connection, email: str = "medica@teste.com", crm: str = "000030-SP") -> int:
    return inserir(conexao, "users", name="Médica", email=email, role="medico", specialty="clinica_geral", crm=crm)

@pytest.fixture
def cenario() -> dict[str, int]:
    with engine.begin() as conexao:
        medico = criar_medico(conexao)
        outro_medico = criar_medico(conexao, "outra@teste.com", "000031-SP")
        recepcao = inserir(conexao, "users", name="Recepção", email="recepcao@teste.com", role="recepcionista")
        paciente = inserir(conexao, "patients", name="Paciente da Agenda")
    return {"medico": medico, "outro_medico": outro_medico, "recepcao": recepcao, "paciente": paciente}

def agendar(
    cenario: dict[str, int],
    status: str = "agendado",
    medico: str = "medico",
    inicio: str = INICIO,
    fim: str = FIM,
    cancelado_em: Optional[str] = None,
    **extras: object,
) -> int:
    colunas = {
        "medico_id": cenario[medico],
        "paciente_id": cenario["paciente"],
        "inicio": inicio,
        "fim": fim,
        "status": status,
        "origem": "recepcao",
        "criado_por_user_id": cenario["recepcao"],
        **extras,
    }
    if cancelado_em is not None:
        colunas["cancelado_em"] = cancelado_em
        colunas["cancelado_por_user_id"] = cenario["recepcao"]
    with engine.begin() as conexao:
        return inserir(conexao, "appointments", **colunas)

def cancelar(agendamento_id: int, recepcao: int) -> None:
    with engine.begin() as conexao:
        conexao.execute(
            text(
                "UPDATE appointments SET status = 'cancelado', cancelado_em = now(), cancelado_por_user_id = :recepcao "
                "WHERE id = :id"
            ),
            {"id": agendamento_id, "recepcao": recepcao},
        )

@pytest.mark.parametrize("segundo_status", ["agendado", "confirmado"])
def test_dois_agendamentos_ativos_no_mesmo_horario_do_medico_sao_recusados(
    cenario: dict[str, int], segundo_status: str
) -> None:
    agendar(cenario)

    with pytest.raises(IntegrityError, match="uq_appointments_medico_id_inicio_ativo"):
        agendar(cenario, status=segundo_status)

def test_cancelar_libera_o_horario_para_outro_agendamento(cenario: dict[str, int]) -> None:
    primeiro = agendar(cenario)
    cancelar(primeiro, cenario["recepcao"])

    segundo = agendar(cenario)

    assert consultar("SELECT count(*) FROM appointments WHERE inicio = :inicio", inicio=INICIO) == 2
    assert consultar("SELECT status FROM appointments WHERE id = :id", id=segundo) == "agendado"

def test_horarios_inativos_e_outro_medico_nao_disputam_o_horario(cenario: dict[str, int]) -> None:
    agendar(cenario, status="cancelado", cancelado_em="2026-11-01 10:00:00+00")
    agendar(cenario, status="cancelado", cancelado_em="2026-11-01 11:00:00+00")
    agendar(cenario, status="faltou")
    agendar(cenario, status="realizado")
    agendar(cenario)
    agendar(cenario, medico="outro_medico")

    assert consultar("SELECT count(*) FROM appointments") == 6

@pytest.mark.parametrize("fim", [INICIO, "2026-11-03 14:00:00+00"])
def test_fim_que_nao_passa_do_inicio_e_recusado(cenario: dict[str, int], fim: str) -> None:
    with pytest.raises(IntegrityError, match="ck_appointments_fim_depois_do_inicio"):
        agendar(cenario, fim=fim)

def test_cancelado_sem_data_e_ativo_com_data_de_cancelamento_sao_recusados(cenario: dict[str, int]) -> None:
    with pytest.raises(IntegrityError, match="ck_appointments_cancelamento"):
        agendar(cenario, status="cancelado")
    with pytest.raises(IntegrityError, match="ck_appointments_cancelamento"):
        agendar(cenario, cancelado_em="2026-11-01 10:00:00+00")

@pytest.mark.parametrize(
    ("coluna", "valor", "restricao"),
    [("status", "concluido", "ck_appointments_status"), ("origem", "medico", "ck_appointments_origem")],
)
def test_status_e_origem_fora_do_vocabulario_sao_recusados(
    cenario: dict[str, int], coluna: str, valor: str, restricao: str
) -> None:
    with pytest.raises(IntegrityError, match=restricao):
        agendar(cenario, **{coluna: valor})

def test_uma_consulta_pertence_a_um_agendamento_so(cenario: dict[str, int]) -> None:
    with engine.begin() as conexao:
        consulta = inserir(conexao, "consultations", paciente_id=cenario["paciente"], medico_id=cenario["medico"])
    agendar(cenario, status="realizado", consultation_id=consulta)

    with pytest.raises(IntegrityError, match="uq_appointments_consultation_id"):
        agendar(
            cenario,
            status="realizado",
            inicio="2026-11-03 15:00:00+00",
            fim="2026-11-03 15:30:00+00",
            consultation_id=consulta,
        )

def test_apagar_a_consulta_solta_o_agendamento_e_apagar_o_paciente_leva_os_agendamentos(
    cenario: dict[str, int]
) -> None:
    with engine.begin() as conexao:
        consulta = inserir(conexao, "consultations", paciente_id=cenario["paciente"], medico_id=cenario["medico"])
    agendamento = agendar(cenario, status="realizado", consultation_id=consulta)

    with engine.begin() as conexao:
        conexao.execute(text("DELETE FROM consultations WHERE id = :id"), {"id": consulta})
    consulta_depois = consultar("SELECT consultation_id FROM appointments WHERE id = :id", id=agendamento)
    with engine.begin() as conexao:
        conexao.execute(text("DELETE FROM patients WHERE id = :id"), {"id": cenario["paciente"]})

    assert consulta_depois is None
    assert consultar("SELECT count(*) FROM appointments") == 0

def test_status_nasce_agendado_pelo_padrao_do_banco(cenario: dict[str, int]) -> None:
    with engine.begin() as conexao:
        agendamento = inserir(
            conexao,
            "appointments",
            medico_id=cenario["medico"],
            paciente_id=cenario["paciente"],
            inicio=INICIO,
            fim=FIM,
            origem="paciente",
            criado_por_user_id=cenario["recepcao"],
        )

    assert consultar("SELECT status FROM appointments WHERE id = :id", id=agendamento) == "agendado"

def test_indice_do_horario_ativo_e_unico_e_parcial() -> None:
    definicao = consultar(
        "SELECT indexdef FROM pg_indexes WHERE indexname = 'uq_appointments_medico_id_inicio_ativo'"
    )

    assert definicao.startswith("CREATE UNIQUE INDEX")
    assert "(medico_id, inicio)" in definicao
    assert "WHERE" in definicao
    assert "'agendado'" in definicao and "'confirmado'" in definicao
    assert "'cancelado'" not in definicao

@pytest.mark.parametrize(
    ("colunas", "restricao"),
    [
        ({"dia_semana": 7, "hora_inicio": "08:00", "hora_fim": "12:00"}, "ck_doctor_schedules_dia_semana"),
        ({"dia_semana": -1, "hora_inicio": "08:00", "hora_fim": "12:00"}, "ck_doctor_schedules_dia_semana"),
        ({"dia_semana": 0, "hora_inicio": "12:00", "hora_fim": "12:00"}, "ck_doctor_schedules_horario"),
        ({"dia_semana": 0, "hora_inicio": "14:00", "hora_fim": "12:00"}, "ck_doctor_schedules_horario"),
    ],
)
def test_janela_fora_da_semana_ou_sem_duracao_e_recusada(
    cenario: dict[str, int], colunas: dict[str, object], restricao: str
) -> None:
    with pytest.raises(IntegrityError, match=restricao):
        with engine.begin() as conexao:
            inserir(conexao, "doctor_schedules", medico_id=cenario["medico"], **colunas)

def test_dois_turnos_no_mesmo_dia_cabem_com_o_almoco_entre_eles(cenario: dict[str, int]) -> None:
    with engine.begin() as conexao:
        for inicio, fim in (("08:00", "12:00"), ("14:00", "18:00")):
            inserir(conexao, "doctor_schedules", medico_id=cenario["medico"], dia_semana=0, hora_inicio=inicio, hora_fim=fim)

    assert consultar("SELECT count(*) FROM doctor_schedules WHERE dia_semana = 0") == 2

def test_conta_nasce_com_consulta_de_30_minutos_e_duracao_zero_e_recusada(cenario: dict[str, int]) -> None:
    assert consultar("SELECT duracao_consulta_min FROM users WHERE id = :id", id=cenario["medico"]) == 30

    with pytest.raises(IntegrityError, match="ck_users_duracao_consulta_min"):
        with engine.begin() as conexao:
            conexao.execute(
                text("UPDATE users SET duracao_consulta_min = 0 WHERE id = :id"), {"id": cenario["medico"]}
            )
