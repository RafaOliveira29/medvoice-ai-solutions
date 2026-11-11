from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import SessionLocal, engine
from app.exceptions import ForbiddenError, NotFoundError
from app.models.enums import Papel
from app.services.exam_request import (
    MENSAGEM_CONSULTA_DE_OUTRO_PACIENTE,
    MENSAGEM_CONSULTA_INEXISTENTE,
    ExamRequestService,
)
from app.services.patient import MENSAGEM_PACIENTE_COM_HISTORICO
from app.services.policies import MENSAGEM_PEDIDO_NAO_ENCONTRADO
from tests.test_politicas import usuario

ROTA = "/exam-requests"
ID_INEXISTENTE = 999999
HEMOGRAMA = {"descricao": "Hemograma completo"}
GLICEMIA = {"descricao": "Glicemia de jejum"}
TSH = {"descricao": "TSH"}

def criar_paciente(cliente: TestClient, nome: str = "Paciente do Pedido") -> int:
    resposta = cliente.post("/patients/", json={"name": nome})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def criar_consulta(cliente: TestClient, paciente_id: int) -> int:
    resposta = cliente.post("/consultations/", json={"paciente_id": paciente_id})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def criar_pedido(cliente: TestClient, paciente_id: int, **campos: Any) -> dict[str, Any]:
    corpo = {"paciente_id": paciente_id, "exames": [HEMOGRAMA, GLICEMIA]} | campos
    resposta = cliente.post(ROTA, json=corpo)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()

def descricoes(pedido: dict[str, Any]) -> list[str]:
    return [exame["descricao"] for exame in pedido["exames"]]

def ids(pedido: dict[str, Any]) -> list[int]:
    return [exame["id"] for exame in pedido["exames"]]

def estado_dos_pedidos() -> list[tuple[object, ...]]:
    with engine.connect() as conexao:
        pedidos = conexao.execute(
            text("SELECT id, consultation_id, indicacao_clinica FROM exam_requests ORDER BY id")
        ).all()
        exames = conexao.execute(
            text("SELECT id, exam_request_id, ordem, descricao FROM exam_request_items ORDER BY id")
        ).all()
    return [tuple(linha) for linha in (*pedidos, *exames)]

def test_pedido_guarda_os_exames_na_ordem_com_medico_e_crm(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)

    pedido = criar_pedido(cliente_medico, paciente_id, indicacao_clinica="  Investigação de cansaço  ")
    lido = cliente_medico.get(f"{ROTA}/{pedido['id']}").json()

    assert descricoes(pedido) == ["Hemograma completo", "Glicemia de jejum"]
    assert pedido["indicacao_clinica"] == "Investigação de cansaço"
    assert (pedido["paciente_id"], pedido["consultation_id"]) == (paciente_id, None)
    assert pedido["medico_crm"] == "000001-SP"
    assert pedido["medico_nome"]
    assert pedido["data"]
    assert lido == pedido

@pytest.mark.parametrize("indicacao", [None, "", "   "])
def test_indicacao_clinica_e_opcional(cliente_medico: TestClient, indicacao: Any) -> None:
    pedido = criar_pedido(cliente_medico, criar_paciente(cliente_medico), indicacao_clinica=indicacao)

    assert pedido["indicacao_clinica"] is None

@pytest.mark.parametrize(
    "campos",
    [
        {"exames": []},
        {"exames": [{"descricao": "   "}]},
        {"exames": [{"descricao": "x" * 201}]},
        {"exames": [HEMOGRAMA] * 21},
        {"exames": [HEMOGRAMA], "indicacao_clinica": "x" * 1001},
        {},
    ],
    ids=["sem-exame", "exame-em-branco", "exame-longo", "exames-demais", "indicacao-longa", "sem-lista"],
)
def test_pedido_fora_da_regra_responde_422(cliente_medico: TestClient, campos: dict[str, Any]) -> None:
    paciente_id = criar_paciente(cliente_medico)

    resposta = cliente_medico.post(ROTA, json={"paciente_id": paciente_id} | campos)

    assert resposta.status_code == 422
    assert estado_dos_pedidos() == []

def test_pedido_para_paciente_inexistente_responde_404(cliente_medico: TestClient) -> None:
    resposta = cliente_medico.post(ROTA, json={"paciente_id": ID_INEXISTENTE, "exames": [HEMOGRAMA]})

    assert resposta.status_code == 404

def test_pedido_ligado_a_consulta_do_mesmo_paciente(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    consulta_id = criar_consulta(cliente_medico, paciente_id)

    pedido = criar_pedido(cliente_medico, paciente_id, consultation_id=consulta_id)

    assert pedido["consultation_id"] == consulta_id

@pytest.mark.parametrize(
    ("consulta", "mensagem"),
    [("de-outro-paciente", MENSAGEM_CONSULTA_DE_OUTRO_PACIENTE), ("inexistente", MENSAGEM_CONSULTA_INEXISTENTE)],
)
def test_consulta_que_nao_e_do_paciente_responde_400(cliente_medico: TestClient, consulta: str, mensagem: str) -> None:
    paciente_id = criar_paciente(cliente_medico)
    consulta_id = (
        criar_consulta(cliente_medico, criar_paciente(cliente_medico, "Outro")) if consulta != "inexistente" else ID_INEXISTENTE
    )
    existente = criar_pedido(cliente_medico, paciente_id)
    antes = estado_dos_pedidos()

    criacao = cliente_medico.post(ROTA, json={"paciente_id": paciente_id, "exames": [HEMOGRAMA], "consultation_id": consulta_id})
    edicao = cliente_medico.put(f"{ROTA}/{existente['id']}", json={"consultation_id": consulta_id})

    assert (criacao.status_code, criacao.json()) == (400, {"detail": mensagem})
    assert (edicao.status_code, edicao.json()) == (400, {"detail": mensagem})
    assert estado_dos_pedidos() == antes

def test_lista_do_paciente_vem_do_mais_recente_e_so_dele(cliente_medico: TestClient, cliente_outro_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    primeiro = criar_pedido(cliente_medico, paciente_id)
    segundo = criar_pedido(cliente_outro_medico, paciente_id, exames=[TSH])
    criar_pedido(cliente_medico, criar_paciente(cliente_medico, "Outro"))

    lista = cliente_medico.get(f"/patients/{paciente_id}/exam-requests")

    assert lista.status_code == 200
    assert [pedido["id"] for pedido in lista.json()] == [segundo["id"], primeiro["id"]]
    assert lista.json()[0]["medico_crm"] == "000003-SP"

def test_lista_de_paciente_inexistente_responde_404(cliente_medico: TestClient) -> None:
    assert cliente_medico.get(f"/patients/{ID_INEXISTENTE}/exam-requests").status_code == 404

def test_put_mantem_o_id_do_exame_editado_cria_o_novo_e_tira_o_ausente(cliente_medico: TestClient) -> None:
    pedido = criar_pedido(cliente_medico, criar_paciente(cliente_medico))
    hemograma_id, glicemia_id = ids(pedido)

    resposta = cliente_medico.put(
        f"{ROTA}/{pedido['id']}",
        json={"exames": [TSH, {"id": glicemia_id, "descricao": "Glicemia de jejum de 8 horas"}]},
    )
    lido = cliente_medico.get(f"{ROTA}/{pedido['id']}").json()

    assert resposta.status_code == 200
    assert descricoes(resposta.json()) == ["TSH", "Glicemia de jejum de 8 horas"]
    assert ids(resposta.json())[1] == glicemia_id
    assert hemograma_id not in ids(resposta.json())
    assert lido == resposta.json()

def test_put_reordena_sem_trocar_os_ids(cliente_medico: TestClient) -> None:
    pedido = criar_pedido(cliente_medico, criar_paciente(cliente_medico))
    hemograma, glicemia = pedido["exames"]

    resposta = cliente_medico.put(f"{ROTA}/{pedido['id']}", json={"exames": [glicemia, hemograma]})

    assert resposta.json()["exames"] == [glicemia, hemograma]

@pytest.mark.parametrize("caso", ["de-outro-pedido", "repetido", "inexistente"])
def test_put_com_id_que_nao_e_do_pedido_responde_400_sem_mexer(cliente_medico: TestClient, caso: str) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedido = criar_pedido(cliente_medico, paciente_id)
    outro = criar_pedido(cliente_medico, paciente_id, exames=[TSH])
    proprio_id = ids(pedido)[0]
    exames = {
        "de-outro-pedido": [{"id": ids(outro)[0], "descricao": "TSH"}],
        "repetido": [{"id": proprio_id, "descricao": "A"}, {"id": proprio_id, "descricao": "B"}],
        "inexistente": [{"id": ID_INEXISTENTE, "descricao": "TSH"}],
    }[caso]
    antes = estado_dos_pedidos()

    resposta = cliente_medico.put(f"{ROTA}/{pedido['id']}", json={"exames": exames, "indicacao_clinica": "Nova"})

    assert resposta.status_code == 400
    assert estado_dos_pedidos() == antes

def test_put_sem_exames_nao_mexe_na_lista_e_desliga_a_consulta(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedido = criar_pedido(
        cliente_medico, paciente_id, consultation_id=criar_consulta(cliente_medico, paciente_id), indicacao_clinica="Antiga"
    )

    resposta = cliente_medico.put(f"{ROTA}/{pedido['id']}", json={"consultation_id": None, "indicacao_clinica": "Nova"})

    assert resposta.status_code == 200
    assert resposta.json()["exames"] == pedido["exames"]
    assert (resposta.json()["consultation_id"], resposta.json()["indicacao_clinica"]) == (None, "Nova")

def test_put_que_esvazia_a_lista_responde_422(cliente_medico: TestClient) -> None:
    pedido = criar_pedido(cliente_medico, criar_paciente(cliente_medico))

    assert cliente_medico.put(f"{ROTA}/{pedido['id']}", json={"exames": []}).status_code == 422

def test_outro_medico_le_mas_nao_edita_nem_exclui(cliente_medico: TestClient, cliente_outro_medico: TestClient) -> None:
    pedido = criar_pedido(cliente_medico, criar_paciente(cliente_medico))
    antes = estado_dos_pedidos()

    leitura = cliente_outro_medico.get(f"{ROTA}/{pedido['id']}")
    edicao = cliente_outro_medico.put(f"{ROTA}/{pedido['id']}", json={"indicacao_clinica": "Outro"})
    exclusao = cliente_outro_medico.delete(f"{ROTA}/{pedido['id']}")

    assert leitura.status_code == 200
    assert (edicao.status_code, edicao.json()) == (404, {"detail": MENSAGEM_PEDIDO_NAO_ENCONTRADO})
    assert (exclusao.status_code, exclusao.json()) == (404, {"detail": MENSAGEM_PEDIDO_NAO_ENCONTRADO})
    assert estado_dos_pedidos() == antes

def test_exclusao_do_dono_leva_os_exames(cliente_medico: TestClient) -> None:
    pedido = criar_pedido(cliente_medico, criar_paciente(cliente_medico))

    resposta = cliente_medico.delete(f"{ROTA}/{pedido['id']}")

    assert resposta.status_code == 204
    assert cliente_medico.get(f"{ROTA}/{pedido['id']}").status_code == 404
    assert estado_dos_pedidos() == []

def test_excluir_a_consulta_mantem_o_pedido_sem_a_ligacao(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    consulta_id = criar_consulta(cliente_medico, paciente_id)
    pedido = criar_pedido(cliente_medico, paciente_id, consultation_id=consulta_id)

    assert cliente_medico.delete(f"/consultations/{consulta_id}").status_code == 204

    assert cliente_medico.get(f"{ROTA}/{pedido['id']}").json()["consultation_id"] is None

def test_ficha_com_pedido_de_exame_nao_pode_ser_excluida(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    criar_pedido(cliente_medico, paciente_id)

    resposta = cliente_medico.delete(f"/patients/{paciente_id}")

    assert (resposta.status_code, resposta.json()) == (409, {"detail": MENSAGEM_PACIENTE_COM_HISTORICO})
    assert len(estado_dos_pedidos()) == 3

# pela rota, só o médico chega ao guard de leitura: chamando o service, ele prova que continua no caminho
def test_service_barra_a_leitura_de_quem_a_rota_nao_deixaria_chegar(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedido_id = criar_pedido(cliente_medico, paciente_id)["id"]

    with SessionLocal() as db:
        service = ExamRequestService(db)
        lido_pelo_dono_da_ficha = service.get_exam_request_by_id(pedido_id, usuario(Papel.PACIENTE, patient_id=paciente_id))
        with pytest.raises(NotFoundError, match=MENSAGEM_PEDIDO_NAO_ENCONTRADO):
            service.get_exam_request_by_id(pedido_id, usuario(Papel.PACIENTE, patient_id=paciente_id + 1))
        with pytest.raises(ForbiddenError):
            service.get_exam_request_by_id(pedido_id, usuario(Papel.RECEPCIONISTA))

    assert lido_pelo_dono_da_ficha.id == pedido_id
