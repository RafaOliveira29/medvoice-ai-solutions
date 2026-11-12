from datetime import date, datetime, timedelta
from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from app.exceptions import ForbiddenError
from app.services.appointment import (
    MENSAGEM_PAGINACAO_SEM_PACIENTE,
    MENSAGEM_PERIODO_INCOMPLETO,
    MENSAGEM_PERIODO_INVALIDO,
    MENSAGEM_PERIODO_OU_PACIENTE,
)
from app.services.policies import MENSAGEM_AGENDA_DE_OUTRO_MEDICO
from tests.conftest import vincular_conta_do_paciente
from tests.test_agenda import SEGUNDA, agenda, local, periodo

CORPO_403 = {"detail": str(ForbiddenError())}

def inserir(medico: int, paciente: int, inicio: datetime, status: str = "agendado") -> int:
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
                "cancelado_em": inicio if status == "cancelado" else None,
            },
        ).scalar_one()

def ids(resposta: Any) -> list[int]:
    assert resposta.status_code == 200, resposta.text
    return [item["id"] for item in resposta.json()]

def inicio_de(agendamento: int) -> datetime:
    with engine.connect() as conexao:
        return conexao.execute(text("SELECT inicio FROM appointments WHERE id = :id"), {"id": agendamento}).scalar_one()

def dia(deslocamento: int) -> date:
    return SEGUNDA + timedelta(days=deslocamento)

@pytest.fixture
def do_dia(agenda: dict[str, int]) -> dict[str, int]:
    return {
        "agendado": inserir(agenda["medico"], agenda["paciente"], local(10, 0)),
        "cancelado": inserir(agenda["medico"], agenda["outro_paciente"], local(10, 30), "cancelado"),
        "faltou": inserir(agenda["medico"], agenda["outro_paciente"], local(8, 0), "faltou"),
        "confirmado": inserir(agenda["outro_medico"], agenda["paciente"], local(11, 0), "confirmado"),
    }

@pytest.fixture
def historico(agenda: dict[str, int]) -> list[int]:
    # do mais antigo ao mais recente, mais de 31 dias e com os dois médicos
    return [
        inserir(agenda["medico"], agenda["paciente"], local(10, 0, dia(-63)), "faltou"),
        inserir(agenda["outro_medico"], agenda["paciente"], local(10, 0, dia(-42)), "realizado"),
        inserir(agenda["medico"], agenda["paciente"], local(10, 0, dia(-7)), "cancelado"),
        inserir(agenda["outro_medico"], agenda["paciente"], local(10, 0)),
        inserir(agenda["medico"], agenda["paciente"], local(14, 0, dia(7))),
    ]

def test_sem_status_vem_tudo_e_com_status_so_os_pedidos(
    do_dia: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    todos = cliente_recepcionista.get("/appointments", params=periodo())
    cancelados = cliente_recepcionista.get("/appointments", params={**periodo(), "status": "cancelado"})
    encerrados = cliente_recepcionista.get("/appointments", params={**periodo(), "status": ["faltou", "cancelado"]})

    assert sorted(ids(todos)) == sorted(do_dia.values())
    assert ids(cancelados) == [do_dia["cancelado"]]
    assert ids(encerrados) == [do_dia["faltou"], do_dia["cancelado"]]

def test_status_fora_da_lista_responde_422(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    resposta = cliente_recepcionista.get("/appointments", params={**periodo(), "status": "remarcado"})

    assert resposta.status_code == 422

def test_lista_do_paciente_traz_todo_o_historico_do_mais_recente_ao_mais_antigo(
    agenda: dict[str, int], historico: list[int], do_dia: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    resposta = cliente_recepcionista.get("/appointments", params={"paciente_id": agenda["paciente"]})

    esperados = sorted([*historico, do_dia["agendado"], do_dia["confirmado"]], key=lambda i: (inicio_de(i), i), reverse=True)
    assert ids(resposta) == esperados
    assert all(item["paciente_id"] == agenda["paciente"] for item in resposta.json())

def test_lista_do_paciente_pagina_por_limit_e_offset(
    agenda: dict[str, int], historico: list[int], cliente_recepcionista: TestClient
) -> None:
    filtro = {"paciente_id": agenda["paciente"]}

    primeira = cliente_recepcionista.get("/appointments", params={**filtro, "limit": 2})
    segunda = cliente_recepcionista.get("/appointments", params={**filtro, "limit": 2, "offset": 2})
    alem_do_fim = cliente_recepcionista.get("/appointments", params={**filtro, "offset": 10})

    recentes_primeiro = list(reversed(historico))
    assert ids(primeira) == recentes_primeiro[:2]
    assert ids(segunda) == recentes_primeiro[2:4]
    assert ids(alem_do_fim) == []

def test_lista_do_paciente_vem_em_paginas_de_50_sem_limit(
    agenda: dict[str, int], cliente_recepcionista: TestClient
) -> None:
    for semana in range(51):
        inserir(agenda["medico"], agenda["paciente"], local(10, 0, dia(-7 * (semana + 1))), "realizado")

    resposta = cliente_recepcionista.get("/appointments", params={"paciente_id": agenda["paciente"]})

    assert len(ids(resposta)) == 50

@pytest.mark.parametrize(
    "parametros",
    [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"offset": 1_000_001}],
    ids=["limit-0", "limit-101", "offset-negativo", "offset-acima-do-teto"],
)
def test_paginacao_fora_dos_limites_responde_422(
    agenda: dict[str, int], cliente_recepcionista: TestClient, parametros: dict[str, int]
) -> None:
    resposta = cliente_recepcionista.get("/appointments", params={"paciente_id": agenda["paciente"], **parametros})

    assert resposta.status_code == 422

def test_lista_do_paciente_aceita_periodo_sem_o_teto_de_31_dias(
    agenda: dict[str, int], historico: list[int], cliente_recepcionista: TestClient
) -> None:
    resposta = cliente_recepcionista.get(
        "/appointments", params={"paciente_id": agenda["paciente"], **periodo(dia(-70), dia(-1))}
    )

    assert ids(resposta) == [historico[2], historico[1], historico[0]]

def test_lista_do_paciente_combina_status_e_medico(
    agenda: dict[str, int], historico: list[int], cliente_recepcionista: TestClient
) -> None:
    filtro = {"paciente_id": agenda["paciente"]}

    faltas = cliente_recepcionista.get("/appointments", params={**filtro, "status": "faltou"})
    do_outro_medico = cliente_recepcionista.get("/appointments", params={**filtro, "medico_id": agenda["outro_medico"]})

    assert ids(faltas) == [historico[0]]
    assert ids(do_outro_medico) == [historico[3], historico[1]]

def test_paciente_inexistente_devolve_lista_vazia(agenda: dict[str, int], cliente_recepcionista: TestClient) -> None:
    resposta = cliente_recepcionista.get("/appointments", params={"paciente_id": 999999})

    assert (resposta.status_code, resposta.json()) == (200, [])

@pytest.mark.parametrize(
    ("parametros", "mensagem"),
    [
        ({}, MENSAGEM_PERIODO_OU_PACIENTE),
        ({"data_inicio": SEGUNDA.isoformat()}, MENSAGEM_PERIODO_INCOMPLETO),
        ({"data_fim": SEGUNDA.isoformat()}, MENSAGEM_PERIODO_INCOMPLETO),
        ({**periodo(), "limit": 10}, MENSAGEM_PAGINACAO_SEM_PACIENTE),
        ({**periodo(), "offset": 0}, MENSAGEM_PAGINACAO_SEM_PACIENTE),
        (periodo(SEGUNDA, dia(31)), MENSAGEM_PERIODO_INVALIDO),
    ],
    ids=["sem-periodo", "so-inicio", "so-fim", "limit-sem-paciente", "offset-sem-paciente", "acima-de-31-dias"],
)
def test_sem_paciente_o_periodo_e_obrigatorio_e_a_paginacao_recusada(
    agenda: dict[str, int], cliente_recepcionista: TestClient, parametros: dict[str, Any], mensagem: str
) -> None:
    resposta = cliente_recepcionista.get("/appointments", params=parametros)

    assert (resposta.status_code, resposta.json()) == (400, {"detail": mensagem})

@pytest.mark.parametrize(
    ("parametros", "mensagem"),
    [
        ({"data_inicio": dia(-10).isoformat()}, MENSAGEM_PERIODO_INCOMPLETO),
        (periodo(dia(-1), dia(-10)), MENSAGEM_PERIODO_INVALIDO),
    ],
    ids=["periodo-pela-metade", "fim-antes-do-inicio"],
)
def test_com_paciente_o_periodo_continua_conferido(
    agenda: dict[str, int], cliente_recepcionista: TestClient, parametros: dict[str, str], mensagem: str
) -> None:
    resposta = cliente_recepcionista.get("/appointments", params={"paciente_id": agenda["paciente"], **parametros})

    assert (resposta.status_code, resposta.json()) == (400, {"detail": mensagem})

def test_medico_ve_o_historico_do_paciente_so_com_ele(
    agenda: dict[str, int], historico: list[int], cliente_medico: TestClient
) -> None:
    sem_medico = cliente_medico.get("/appointments", params={"paciente_id": agenda["paciente"]})
    com_o_proprio = cliente_medico.get(
        "/appointments", params={"paciente_id": agenda["paciente"], "medico_id": agenda["medico"]}
    )

    assert ids(sem_medico) == [historico[4], historico[2], historico[0]]
    assert ids(com_o_proprio) == ids(sem_medico)
    assert all(item["medico_id"] == agenda["medico"] for item in sem_medico.json())

def test_medico_pedindo_o_historico_com_outro_medico_recebe_o_mesmo_403_de_hoje(
    agenda: dict[str, int], historico: list[int], cliente_medico: TestClient
) -> None:
    resposta = cliente_medico.get(
        "/appointments", params={"paciente_id": agenda["paciente"], "medico_id": agenda["outro_medico"]}
    )

    assert (resposta.status_code, resposta.json()) == (403, {"detail": MENSAGEM_AGENDA_DE_OUTRO_MEDICO})

@pytest.mark.parametrize("papel", ["paciente", "admin"])
def test_paciente_e_administrador_nao_leem_a_agenda_da_equipe_por_paciente(
    request: pytest.FixtureRequest, agenda: dict[str, int], historico: list[int], papel: str
) -> None:
    cliente: TestClient = request.getfixturevalue(f"cliente_{papel}")
    if papel == "paciente":
        vincular_conta_do_paciente(agenda["paciente"])

    resposta = cliente.get("/appointments", params={"paciente_id": agenda["paciente"]})

    assert (resposta.status_code, resposta.json()) == (403, CORPO_403)

def test_portal_filtra_por_status_so_no_proprio_prontuario(
    agenda: dict[str, int], do_dia: dict[str, int], cliente_paciente: TestClient
) -> None:
    vincular_conta_do_paciente(agenda["paciente"])
    falta_propria = inserir(agenda["outro_medico"], agenda["paciente"], local(8, 30), "faltou")

    faltas = cliente_paciente.get("/me/appointments", params={**periodo(), "status": "faltou"})
    ativos = cliente_paciente.get("/me/appointments", params={**periodo(), "status": ["agendado", "confirmado"]})
    todos = cliente_paciente.get("/me/appointments", params=periodo())

    assert ids(faltas) == [falta_propria]
    assert ids(ativos) == [do_dia["agendado"], do_dia["confirmado"]]
    assert sorted(ids(todos)) == sorted([falta_propria, do_dia["agendado"], do_dia["confirmado"]])

def test_portal_com_status_fora_da_lista_responde_422(agenda: dict[str, int], cliente_paciente: TestClient) -> None:
    vincular_conta_do_paciente(agenda["paciente"])

    resposta = cliente_paciente.get("/me/appointments", params={**periodo(), "status": "remarcado"})

    assert resposta.status_code == 422
