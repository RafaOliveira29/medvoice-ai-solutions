from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from app.schemas.prescription import MENSAGEM_RECEITA_VAZIA

ROTA = "/prescriptions/"
DIPIRONA = {"medicamento": "Dipirona 500 mg", "posologia": "1 comprimido a cada 6 horas se dor"}
AMOXICILINA = {"medicamento": "Amoxicilina 500 mg", "posologia": "1 cápsula a cada 8 horas por 7 dias"}

def criar_paciente(cliente: TestClient) -> int:
    resposta = cliente.post("/patients/", json={"name": "Paciente da Receita"})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def criar_receita(cliente: TestClient, paciente_id: int, **campos: Any) -> dict[str, Any]:
    resposta = cliente.post(ROTA, json={"paciente_id": paciente_id, "titulo": "Receita"} | campos)
    assert resposta.status_code == 201
    return resposta.json()

def sem_id(itens: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{chave: valor for chave, valor in item.items() if chave != "id"} for item in itens]

def contar_itens() -> int:
    with engine.connect() as conexao:
        return conexao.execute(text("SELECT count(*) FROM prescription_items")).scalar_one()

def test_receita_com_itens_guarda_medicamento_e_posologia_na_ordem(cliente_medico: TestClient) -> None:
    receita = criar_receita(cliente_medico, criar_paciente(cliente_medico), itens=[DIPIRONA, AMOXICILINA])

    lida = cliente_medico.get(f"{ROTA}{receita['id']}").json()

    assert sem_id(receita["itens"]) == [DIPIRONA, AMOXICILINA]
    assert receita["conteudo"] is None
    assert lida["itens"] == receita["itens"]
    assert all(isinstance(item["id"], int) for item in receita["itens"])

def test_receita_antiga_so_com_conteudo_continua_valendo(cliente_medico: TestClient) -> None:
    receita = criar_receita(cliente_medico, criar_paciente(cliente_medico), conteudo="Uso oral")

    assert (receita["conteudo"], receita["itens"]) == ("Uso oral", [])

@pytest.mark.parametrize("campos", [{}, {"conteudo": "   "}, {"itens": []}])
def test_receita_sem_item_nem_observacao_responde_422(cliente_medico: TestClient, campos: dict[str, Any]) -> None:
    paciente_id = criar_paciente(cliente_medico)

    resposta = cliente_medico.post(ROTA, json={"paciente_id": paciente_id, "titulo": "Receita"} | campos)

    assert resposta.status_code == 422
    assert MENSAGEM_RECEITA_VAZIA in resposta.text

@pytest.mark.parametrize(
    "itens",
    [
        [{"medicamento": "   ", "posologia": "1 vez ao dia"}],
        [{"medicamento": "Dipirona", "posologia": ""}],
        [{"medicamento": "x" * 201, "posologia": "1 vez ao dia"}],
        [{"medicamento": "Dipirona", "posologia": "x" * 501}],
        [{"medicamento": "Dipirona"}],
        [DIPIRONA] * 31,
    ],
)
def test_item_fora_da_regra_responde_422(cliente_medico: TestClient, itens: list[dict[str, Any]]) -> None:
    paciente_id = criar_paciente(cliente_medico)

    resposta = cliente_medico.post(ROTA, json={"paciente_id": paciente_id, "titulo": "Receita", "itens": itens})

    assert resposta.status_code == 422

def test_item_e_aparado(cliente_medico: TestClient) -> None:
    item = {"medicamento": "  Dipirona  ", "posologia": "  1 vez ao dia  "}

    receita = criar_receita(cliente_medico, criar_paciente(cliente_medico), itens=[item])

    assert sem_id(receita["itens"]) == [{"medicamento": "Dipirona", "posologia": "1 vez ao dia"}]

def test_put_com_itens_substitui_a_lista_e_sem_itens_nao_mexe(cliente_medico: TestClient) -> None:
    receita = criar_receita(cliente_medico, criar_paciente(cliente_medico), itens=[DIPIRONA])
    rota = f"{ROTA}{receita['id']}"

    trocada = cliente_medico.put(rota, json={"itens": [AMOXICILINA, DIPIRONA]})
    so_titulo = cliente_medico.put(rota, json={"titulo": "Receita revisada"})

    assert sem_id(trocada.json()["itens"]) == [AMOXICILINA, DIPIRONA]
    assert so_titulo.json()["itens"] == trocada.json()["itens"]
    assert so_titulo.json()["titulo"] == "Receita revisada"
    assert contar_itens() == 2

def test_put_que_esvaziaria_a_receita_responde_400_e_nada_muda(cliente_medico: TestClient) -> None:
    receita = criar_receita(cliente_medico, criar_paciente(cliente_medico), itens=[DIPIRONA])
    rota = f"{ROTA}{receita['id']}"

    resposta = cliente_medico.put(rota, json={"itens": []})

    assert resposta.status_code == 400
    assert resposta.json() == {"detail": MENSAGEM_RECEITA_VAZIA}
    assert cliente_medico.get(rota).json()["itens"] == receita["itens"]

def test_put_tira_os_itens_quando_ha_observacoes(cliente_medico: TestClient) -> None:
    receita = criar_receita(cliente_medico, criar_paciente(cliente_medico), itens=[DIPIRONA])

    resposta = cliente_medico.put(f"{ROTA}{receita['id']}", json={"itens": [], "conteudo": "Suspender a medicação"})

    assert resposta.status_code == 200
    assert (resposta.json()["itens"], resposta.json()["conteudo"]) == ([], "Suspender a medicação")

def test_outro_medico_nao_edita_os_itens(cliente_medico: TestClient, cliente_outro_medico: TestClient) -> None:
    receita = criar_receita(cliente_medico, criar_paciente(cliente_medico), itens=[DIPIRONA])

    resposta = cliente_outro_medico.put(f"{ROTA}{receita['id']}", json={"itens": [AMOXICILINA]})

    assert resposta.status_code == 404
    assert sem_id(cliente_medico.get(f"{ROTA}{receita['id']}").json()["itens"]) == [DIPIRONA]

def test_lista_do_paciente_traz_os_itens(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    criar_receita(cliente_medico, paciente_id, itens=[DIPIRONA])

    lista = cliente_medico.get(f"/patients/{paciente_id}/prescriptions").json()

    assert sem_id(lista[0]["itens"]) == [DIPIRONA]

def test_receita_traz_o_nome_e_o_crm_de_quem_a_criou_inclusive_para_outro_medico(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    receita = criar_receita(cliente_medico, paciente_id, itens=[DIPIRONA])

    lida_pelo_outro = cliente_outro_medico.get(f"{ROTA}{receita['id']}").json()
    lista_do_outro = cliente_outro_medico.get(f"/patients/{paciente_id}/prescriptions").json()
    editada = cliente_medico.put(f"{ROTA}{receita['id']}", json={"titulo": "Receita revisada"}).json()

    for resposta in (receita, lida_pelo_outro, lista_do_outro[0], editada):
        assert (resposta["medico_nome"], resposta["medico_crm"]) == ("Conta medico da suíte", "000001-SP")

def test_excluir_a_receita_leva_os_itens(cliente_medico: TestClient) -> None:
    receita = criar_receita(cliente_medico, criar_paciente(cliente_medico), itens=[DIPIRONA, AMOXICILINA])

    exclusao = cliente_medico.delete(f"{ROTA}{receita['id']}")

    assert exclusao.status_code == 204
    assert contar_itens() == 0
