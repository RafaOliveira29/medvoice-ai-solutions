import re
from pathlib import Path
from typing import Any
import pytest
from fastapi.testclient import TestClient
from app.exceptions import ForbiddenError
from tests.conftest import vincular_conta_do_paciente
from tests.pdf_sintetico import pdf_com_texto, pdf_sem_texto

ROTA = "/exam-results/busca"
MARCADORES = re.compile(r"\[\[(.+?)\]\]")
CHAVES_DO_ACHADO = {
    "exam_result_id", "paciente_id", "paciente_nome", "data", "titulo", "exame_descricao", "enviado_pelo_paciente",
    "trecho",
}
TEXTO_DO_PDF = "Glicose de jejum 182 mg/dL acima do valor de referencia"

def criar_paciente(cliente: TestClient, nome: str = "Paciente da Busca") -> int:
    resposta = cliente.post("/patients/", json={"name": nome})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def atender(cliente: TestClient, paciente_id: int) -> None:
    assert cliente.post("/consultations/", json={"paciente_id": paciente_id}).status_code == 201

def pedir_exame(cliente: TestClient, paciente_id: int, descricao: str = "Glicemia de jejum") -> int:
    resposta = cliente.post("/exam-requests", json={"paciente_id": paciente_id, "exames": [{"descricao": descricao}]})
    assert resposta.status_code == 201
    return resposta.json()["exames"][0]["id"]

def anexar(cliente: TestClient, paciente_id: int, conteudo: bytes, **campos: Any) -> int:
    resposta = cliente.post(
        f"/patients/{paciente_id}/exam-results",
        files={"file": ("exame.pdf", conteudo, "application/pdf")},
        data={chave: str(valor) for chave, valor in campos.items()},
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()["id"]

def buscar(cliente: TestClient, termo: str, **parametros: Any) -> dict[str, Any]:
    resposta = cliente.get(ROTA, params={"termo": termo, **parametros})
    assert resposta.status_code == 200, resposta.text
    return resposta.json()

def ids(corpo: dict[str, Any]) -> list[int]:
    return [achado["exam_result_id"] for achado in corpo["resultados"]]

def test_busca_responde_200_porque_vem_antes_da_rota_por_id(cliente_medico: TestClient) -> None:
    assert buscar(cliente_medico, "glicose") == {"total": 0, "resultados": []}

@pytest.mark.parametrize(
    "parametros",
    [{"termo": "ab"}, {"termo": "x" * 201}, {"termo": "glicose", "limit": 0}, {"termo": "glicose", "offset": -1}],
    ids=["termo-curto", "termo-longo", "limit-zero", "offset-negativo"],
)
def test_parametros_fora_do_limite_respondem_422(cliente_medico: TestClient, parametros: dict[str, Any]) -> None:
    assert cliente_medico.get(ROTA, params=parametros).status_code == 422

def test_acha_pelo_texto_do_pdf_com_o_contrato_e_sem_o_texto_inteiro(
    cliente_medico: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico, "Helena Prado")
    exame_id = pedir_exame(cliente_medico, paciente_id)
    resultado_id = anexar(cliente_medico, paciente_id, pdf_com_texto(TEXTO_DO_PDF), titulo="Laboratorio Central",
                          exam_request_item_id=exame_id)

    corpo = buscar(cliente_medico, "glicose")

    assert corpo["total"] == 1
    achado = corpo["resultados"][0]
    assert set(achado) == CHAVES_DO_ACHADO
    assert (achado["exam_result_id"], achado["paciente_id"], achado["paciente_nome"]) == (
        resultado_id, paciente_id, "Helena Prado"
    )
    assert (achado["titulo"], achado["exame_descricao"], achado["enviado_pelo_paciente"]) == (
        "Laboratorio Central", "Glicemia de jejum", False
    )
    assert MARCADORES.findall(achado["trecho"]) == ["Glicose"]

def test_ultima_palavra_vale_como_comeco_e_o_nome_casa_junto(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    helena = criar_paciente(cliente_medico, "Helena Prado")
    bruno = criar_paciente(cliente_medico, "Bruno Lima")
    pedir_exame(cliente_medico, helena)
    pedir_exame(cliente_medico, bruno)
    da_helena = anexar(cliente_medico, helena, pdf_com_texto(TEXTO_DO_PDF))
    anexar(cliente_medico, bruno, pdf_com_texto(TEXTO_DO_PDF))

    assert buscar(cliente_medico, "glic")["total"] == 2
    assert ids(buscar(cliente_medico, "helena glic")) == [da_helena]

def test_pdf_sem_texto_nunca_aparece_nem_pelo_titulo(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedir_exame(cliente_medico, paciente_id)
    anexar(cliente_medico, paciente_id, pdf_sem_texto(), titulo="Glicose digitalizada")

    assert buscar(cliente_medico, "glicose") == {"total": 0, "resultados": []}

def test_escopo_e_o_dos_pacientes_com_consulta_ou_pedido_do_medico(
    cliente_medico: TestClient, cliente_outro_medico: TestClient, pasta_de_documentos: Path
) -> None:
    por_consulta = criar_paciente(cliente_medico, "Paciente da Consulta")
    por_pedido = criar_paciente(cliente_medico, "Paciente do Pedido")
    de_outro = criar_paciente(cliente_medico, "Paciente de Outro Medico")
    atender(cliente_medico, por_consulta)
    pedir_exame(cliente_medico, por_pedido)
    atender(cliente_outro_medico, de_outro)
    da_consulta = anexar(cliente_outro_medico, por_consulta, pdf_com_texto(TEXTO_DO_PDF))
    do_pedido = anexar(cliente_medico, por_pedido, pdf_com_texto(TEXTO_DO_PDF))
    alheio = anexar(cliente_medico, de_outro, pdf_com_texto(TEXTO_DO_PDF))

    do_medico = buscar(cliente_medico, "glicose")
    do_outro = buscar(cliente_outro_medico, "glicose")

    assert sorted(ids(do_medico)) == sorted([da_consulta, do_pedido])
    assert ids(do_outro) == [alheio]
    assert buscar(cliente_medico, "glicose", paciente_id=de_outro) == {"total": 0, "resultados": []}
    assert cliente_medico.get(f"/exam-results/{alheio}").status_code == 200

def test_paciente_id_filtra(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    primeiro = criar_paciente(cliente_medico, "Primeiro Paciente")
    segundo = criar_paciente(cliente_medico, "Segundo Paciente")
    pedir_exame(cliente_medico, primeiro)
    pedir_exame(cliente_medico, segundo)
    do_primeiro = anexar(cliente_medico, primeiro, pdf_com_texto(TEXTO_DO_PDF))
    anexar(cliente_medico, segundo, pdf_com_texto(TEXTO_DO_PDF))

    assert ids(buscar(cliente_medico, "glicose", paciente_id=primeiro)) == [do_primeiro]

def test_enviado_pelo_paciente_aparece_com_o_selo(
    cliente_medico: TestClient, cliente_paciente: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    vincular_conta_do_paciente(paciente_id)
    pedir_exame(cliente_medico, paciente_id)
    resposta = cliente_paciente.post(
        "/me/exam-results", files={"file": ("meu.pdf", pdf_com_texto(TEXTO_DO_PDF), "application/pdf")}
    )

    corpo = buscar(cliente_medico, "glicose")

    assert ids(corpo) == [resposta.json()["id"]]
    assert corpo["resultados"][0]["enviado_pelo_paciente"] is True

def test_titulo_vem_antes_do_corpo_e_a_pagina_mantem_o_total(
    cliente_medico: TestClient, pasta_de_documentos: Path
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedir_exame(cliente_medico, paciente_id)
    no_corpo = anexar(cliente_medico, paciente_id, pdf_com_texto(TEXTO_DO_PDF))
    no_titulo = anexar(cliente_medico, paciente_id, pdf_com_texto("Hemoglobina normal"), titulo="Glicose")

    primeira = buscar(cliente_medico, "glicose", limit=1)
    segunda = buscar(cliente_medico, "glicose", limit=1, offset=1)

    assert (primeira["total"], segunda["total"]) == (2, 2)
    assert ids(primeira) + ids(segunda) == [no_titulo, no_corpo]

def test_colchetes_do_pdf_nao_viram_marcador(cliente_medico: TestClient, pasta_de_documentos: Path) -> None:
    paciente_id = criar_paciente(cliente_medico)
    pedir_exame(cliente_medico, paciente_id)
    anexar(cliente_medico, paciente_id, pdf_com_texto("Resultado [[falso]] glicose alterada"))

    trecho = buscar(cliente_medico, "glicose")["resultados"][0]["trecho"]

    assert MARCADORES.findall(trecho) == ["glicose"]

def test_recepcionista_e_paciente_recebem_403(cliente_recepcionista: TestClient, cliente_paciente: TestClient) -> None:
    for cliente in (cliente_recepcionista, cliente_paciente):
        resposta = cliente.get(ROTA, params={"termo": "glicose"})
        assert (resposta.status_code, resposta.json()) == (403, {"detail": str(ForbiddenError())})
