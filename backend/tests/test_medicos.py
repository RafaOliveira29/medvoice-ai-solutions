from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from tests.test_agenda import id_da_conta

def executar(comando_sql: str, **parametros: object) -> None:
    with engine.begin() as conexao:
        conexao.execute(text(comando_sql), parametros)

def nomes(corpo: list[dict[str, Any]]) -> list[str]:
    return [medico["name"] for medico in corpo]

@pytest.fixture
def medicos(cliente_medico: TestClient, cliente_outro_medico: TestClient) -> dict[str, int]:
    medico, outro_medico = id_da_conta("medico.da.suite"), id_da_conta("medico.outro")
    executar("UPDATE users SET name = 'Dra. Bruna' WHERE id = :id", id=medico)
    executar("UPDATE users SET name = 'Dra. Ana', specialty = 'cardiologia' WHERE id = :id", id=outro_medico)
    return {"medico": medico, "outro_medico": outro_medico}

def test_paciente_recebe_so_id_nome_e_especialidade(medicos: dict[str, int], cliente_paciente: TestClient) -> None:
    resposta = cliente_paciente.get("/doctors")

    assert resposta.status_code == 200
    assert resposta.json() == [
        {"id": medicos["outro_medico"], "name": "Dra. Ana", "specialty": "cardiologia", "specialty_nome": "Cardiologia"},
        {"id": medicos["medico"], "name": "Dra. Bruna", "specialty": "clinica_geral", "specialty_nome": "Clínica geral"},
    ]
    assert "@teste.com" not in resposta.text
    assert "-SP" not in resposta.text

@pytest.mark.parametrize("cliente", ["cliente_medico", "cliente_recepcionista", "cliente_paciente"])
def test_os_tres_papeis_recebem_a_mesma_lista_fechada(
    medicos: dict[str, int], cliente: str, request: pytest.FixtureRequest
) -> None:
    corpo = request.getfixturevalue(cliente).get("/doctors").json()

    assert {frozenset(medico) for medico in corpo} == {frozenset({"id", "name", "specialty", "specialty_nome"})}

def test_medico_inativo_fica_de_fora(medicos: dict[str, int], cliente_paciente: TestClient) -> None:
    executar("UPDATE users SET is_active = false WHERE id = :id", id=medicos["outro_medico"])

    assert nomes(cliente_paciente.get("/doctors").json()) == ["Dra. Bruna"]

def test_contas_de_outros_papeis_ficam_de_fora(
    cliente_medico: TestClient, cliente_recepcionista: TestClient, cliente_paciente: TestClient
) -> None:
    assert nomes(cliente_paciente.get("/doctors").json()) == ["Conta medico da suíte"]

def test_filtro_por_especialidade(medicos: dict[str, int], cliente_paciente: TestClient) -> None:
    resposta = cliente_paciente.get("/doctors", params={"specialty": "cardiologia"})

    assert nomes(resposta.json()) == ["Dra. Ana"]

def test_especialidade_sem_medico_devolve_lista_vazia(medicos: dict[str, int], cliente_paciente: TestClient) -> None:
    resposta = cliente_paciente.get("/doctors", params={"specialty": "pediatria"})

    assert (resposta.status_code, resposta.json()) == (200, [])

def test_especialidade_nao_cadastrada_devolve_lista_vazia(medicos: dict[str, int], cliente_paciente: TestClient) -> None:
    resposta = cliente_paciente.get("/doctors", params={"specialty": "astrologia"})

    assert (resposta.status_code, resposta.json()) == (200, [])

def test_codigo_de_especialidade_fora_do_formato_responde_422(medicos: dict[str, int], cliente_paciente: TestClient) -> None:
    assert cliente_paciente.get("/doctors", params={"specialty": "Astro-logia"}).status_code == 422

def test_o_nome_renomeado_chega_a_lista(medicos: dict[str, int], cliente_paciente: TestClient) -> None:
    executar("UPDATE specialties SET name = 'Cardiologia clínica' WHERE code = 'cardiologia'")

    corpo = cliente_paciente.get("/doctors", params={"specialty": "cardiologia"}).json()

    assert [(medico["specialty"], medico["specialty_nome"]) for medico in corpo] == [("cardiologia", "Cardiologia clínica")]
