import re
from pathlib import Path
from typing import Any
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from app.database import engine
from app.exceptions import ForbiddenError
from app.utils.busca import separar_prefixo
from app.utils.trecho import limpar_trecho
from tests.laudo_importado import importar_laudo_pdf

MARCADORES = re.compile(r"\[\[(.+?)\]\]")
ROTA = "/consultations/busca"

def criar_paciente(cliente: TestClient, nome: str = "Paciente da Busca") -> int:
    resposta = cliente.post("/patients/", json={"name": nome})
    assert resposta.status_code == 201
    return resposta.json()["id"]

def criar_laudo(cliente: TestClient, paciente_id: int, laudo: str) -> int:
    consulta = cliente.post("/consultations/", json={"paciente_id": paciente_id})
    assert consulta.status_code == 201
    resposta = cliente.put(f"/consultations/{consulta.json()['id']}", json={"laudo": laudo})
    assert resposta.status_code == 200
    return consulta.json()["id"]

# o laudo importado chega por PDF: a importação grava o arquivo, sempre na pasta temporária
@pytest.fixture(autouse=True)
def documentos_em_pasta_temporaria(pasta_de_documentos: Path) -> Path:
    return pasta_de_documentos

def importar_laudo(
    cliente: TestClient, paciente_id: int, laudo: str = "Texto do documento de outra clinica.", **campos: str
) -> int:
    campos = {"titulo": "Documento externo", "clinica_origem": "Clinica Externa", "data_documento": "2026-01-15"} | campos
    return importar_laudo_pdf(cliente, paciente_id, laudo, **campos)

def buscar(cliente: TestClient, termo: str, **parametros: Any) -> dict[str, Any]:
    resposta = cliente.get(ROTA, params={"termo": termo, **parametros})
    assert resposta.status_code == 200
    return resposta.json()

def trecho_de(cliente: TestClient, termo: str) -> str:
    corpo = buscar(cliente, termo)
    assert corpo["total"] == 1
    return corpo["resultados"][0]["trecho"]

def test_busca_responde_200_porque_vem_antes_da_rota_por_id(cliente_medico: TestClient) -> None:
    resposta = cliente_medico.get(ROTA, params={"termo": "dor"})

    assert resposta.status_code == 200
    assert resposta.json() == {"total": 0, "resultados": []}

@pytest.mark.parametrize("termo", ["do", "   ", "  a  ", "x" * 201, "ab\x00cd"])
def test_termo_fora_do_limite_responde_422(cliente_medico: TestClient, termo: str) -> None:
    resposta = cliente_medico.get(ROTA, params={"termo": termo})

    assert resposta.status_code == 422

def test_termo_ausente_responde_422(cliente_medico: TestClient) -> None:
    assert cliente_medico.get(ROTA).status_code == 422

@pytest.mark.parametrize(
    "parametros", [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"offset": 1_000_001}, {"offset": 10**30}]
)
def test_paginacao_fora_do_limite_responde_422(cliente_medico: TestClient, parametros: dict[str, int]) -> None:
    assert cliente_medico.get(ROTA, params={"termo": "dor", **parametros}).status_code == 422

def test_termo_e_aparado_antes_da_busca(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Paciente com dor lombar persistente.")

    assert buscar(cliente_medico, "  lombar  ")["total"] == 1

def test_medico_nao_acha_laudo_de_outro_medico_mas_le_por_id(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    consulta_id = criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Paciente com dor lombar persistente.")

    do_outro = buscar(cliente_outro_medico, "lombar")
    do_dono = buscar(cliente_medico, "lombar")
    leitura = cliente_outro_medico.get(f"/consultations/{consulta_id}")

    assert do_outro == {"total": 0, "resultados": []}
    assert do_dono["total"] == 1
    assert leitura.status_code == 200

def test_filtro_de_paciente_nao_abre_laudo_de_outro_medico(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico)
    criar_laudo(cliente_medico, paciente_id, "Paciente com dor lombar persistente.")

    assert buscar(cliente_outro_medico, "lombar", paciente_id=paciente_id) == {"total": 0, "resultados": []}

def test_recepcionista_e_paciente_recebem_403(cliente_recepcionista: TestClient, cliente_paciente: TestClient) -> None:
    for cliente in (cliente_recepcionista, cliente_paciente):
        resposta = cliente.get(ROTA, params={"termo": "dor"})
        assert resposta.status_code == 403
        assert resposta.json() == {"detail": str(ForbiddenError())}

def test_sem_sessao_responde_401(client: TestClient) -> None:
    assert client.get(ROTA, params={"termo": "dor"}).status_code == 401

def test_paciente_id_filtra(cliente_medico: TestClient) -> None:
    primeiro, segundo = criar_paciente(cliente_medico, "Primeiro"), criar_paciente(cliente_medico, "Segundo")
    criar_laudo(cliente_medico, primeiro, "Paciente com dor lombar persistente.")
    consulta_do_segundo = criar_laudo(cliente_medico, segundo, "Paciente com lombar sensivel ao toque.")

    corpo = buscar(cliente_medico, "lombar", paciente_id=segundo)

    assert corpo["total"] == 1
    assert [resultado["consultation_id"] for resultado in corpo["resultados"]] == [consulta_do_segundo]

def test_acha_sem_acento_e_pelo_radical_e_marca_a_palavra_original(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Houve redução das dores nas últimas semanas.")

    assert "[[redução]]" in trecho_de(cliente_medico, "reducao")
    assert "[[dores]]" in trecho_de(cliente_medico, "dor")

def test_cabecalho_nao_acha_nem_aparece_no_trecho(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "### Conduta\nRepouso e hidratacao por tres dias.\n")

    trecho = trecho_de(cliente_medico, "hidratacao")

    assert buscar(cliente_medico, "conduta")["total"] == 0
    assert "Conduta" not in trecho
    assert "#" not in trecho

@pytest.mark.parametrize("termo", ["para", "%%%", "___"])
def test_termo_sem_palavra_buscavel_responde_200_vazio(cliente_medico: TestClient, termo: str) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Retorno para reavaliar dor lombar.")

    assert buscar(cliente_medico, termo) == {"total": 0, "resultados": []}

@pytest.mark.parametrize("termo", ["lom%", "lomb_r", "%lombar%x"])
def test_curinga_nao_funciona_como_curinga(cliente_medico: TestClient, termo: str) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Paciente com dor lombar persistente.")

    assert buscar(cliente_medico, termo)["total"] == 0

def test_colchetes_do_laudo_nao_viram_marcador(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Paciente com [[dor]] antiga no joelho [direito].")

    trecho = trecho_de(cliente_medico, "antiga")

    assert MARCADORES.findall(trecho) == ["antiga"]
    assert trecho.count("[") == 2

@pytest.mark.parametrize(
    "laudo",
    [
        "<script>alert(1)</script> Paciente com dor lombar.",
        "<img src=x onerror=alert(1)> Paciente com dor lombar.",
        "<b>Paciente</b> com <a href='x'>dor</a> lombar.",
        "Paciente com dor lombar <img src=x onerror=alert(1) sem fechar",
    ],
)
def test_trecho_nunca_traz_html(cliente_medico: TestClient, laudo: str) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), laudo)

    trecho = trecho_de(cliente_medico, "lombar")

    assert "[[lombar]]" in trecho
    assert "<" not in trecho

def test_palavra_de_tag_aberta_nao_vira_html_com_o_marcador(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Exame anexado <figura src=x onerror=alert(1) sem fechar")

    assert "<" not in trecho_de(cliente_medico, "figura")

def test_sinal_de_menor_clinico_e_preservado(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Pressao < 120 e FC > 80 com dor lombar.")

    trecho = trecho_de(cliente_medico, "lombar")

    assert "< 120" in trecho
    assert "> 80" in trecho

def test_trecho_sai_sem_markdown_e_em_uma_linha(cliente_medico: TestClient) -> None:
    laudo = "**Dor** forte na regiao\n- item lombar\n# Titulo solto\n`codigo` ao lado"
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), laudo)

    trecho = trecho_de(cliente_medico, "lombar")

    assert "[[lombar]]" in trecho
    assert not re.search(r"[*`#\n]", trecho)
    assert not re.search(r"(^|\s)- ", trecho)

@pytest.mark.parametrize(
    "campo, valor, termo",
    [("titulo", "Ecocardiograma de rotina", "ecocardiograma"), ("clinica_origem", "Clinica Cardiovida", "cardiovida")],
)
def test_termo_so_no_titulo_ou_na_clinica_vem_marcado(
    cliente_medico: TestClient, campo: str, valor: str, termo: str
) -> None:
    importar_laudo(cliente_medico, criar_paciente(cliente_medico), **{campo: valor})

    assert MARCADORES.findall(trecho_de(cliente_medico, termo))

def test_termo_no_corpo_traz_o_fragmento_do_corpo(cliente_medico: TestClient) -> None:
    corpo = " ".join(["consulta"] * 80) + " queixa de fibromialgia persistente"
    importar_laudo(cliente_medico, criar_paciente(cliente_medico), titulo="Documento antigo", laudo=corpo)

    trecho = trecho_de(cliente_medico, "fibromialgia")

    assert "[[fibromialgia]]" in trecho
    assert "Documento antigo" not in trecho

def test_resultado_traz_o_contrato_e_nunca_o_laudo_inteiro(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico, "Maria da Busca")
    frase_final = "frase final que nao pode vir no trecho"
    laudo = "Dor lombar no inicio. " + " ".join(["relato"] * 300) + f" {frase_final}"
    consulta_id = importar_laudo(cliente_medico, paciente_id, laudo=laudo, clinica_origem="Clinica Norte")

    corpo = buscar(cliente_medico, "lombar")
    resultado = corpo["resultados"][0]

    assert set(corpo) == {"total", "resultados"}
    assert set(resultado) == {
        "consultation_id", "paciente_id", "paciente_nome", "data", "origem", "laudo_a_mao", "titulo", "clinica_origem",
        "trecho",
    }
    assert (resultado["consultation_id"], resultado["paciente_id"]) == (consulta_id, paciente_id)
    assert (resultado["paciente_nome"], resultado["origem"], resultado["laudo_a_mao"]) == (
        "Maria da Busca", "importado", False
    )
    assert (resultado["titulo"], resultado["clinica_origem"]) == ("Documento externo", "Clinica Norte")
    assert frase_final not in resultado["trecho"]
    assert len(resultado["trecho"]) < len(laudo) / 2

def test_laudo_da_ia_traz_clinica_nula(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Paciente com dor lombar persistente.")

    resultado = buscar(cliente_medico, "lombar")["resultados"][0]

    assert resultado["clinica_origem"] is None
    assert resultado["origem"] == "ia_local"

def test_titulo_vem_antes_do_corpo_na_relevancia(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    no_corpo = importar_laudo(cliente_medico, paciente_id, laudo="Achado de artrose no joelho direito.")
    no_titulo = importar_laudo(cliente_medico, paciente_id, titulo="Artrose avancada")

    ordem = [resultado["consultation_id"] for resultado in buscar(cliente_medico, "artrose")["resultados"]]

    assert ordem == [no_titulo, no_corpo]

def test_paginas_de_mesmo_rank_nao_repetem_nem_embaralham(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    ids = [criar_laudo(cliente_medico, paciente_id, "Paciente com dor lombar persistente.") for _ in range(3)]
    with engine.begin() as conexao:
        conexao.execute(text("UPDATE consultations SET data = '2026-10-01T12:00:00+00:00'"))

    paginas = [buscar(cliente_medico, "lombar", limit=1, offset=offset) for offset in range(3)]

    assert [pagina["total"] for pagina in paginas] == [3, 3, 3]
    assert [pagina["resultados"][0]["consultation_id"] for pagina in paginas] == sorted(ids, reverse=True)

def test_offset_alem_do_fim_mantem_o_total(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Paciente com dor lombar persistente.")

    assert buscar(cliente_medico, "lombar", offset=10) == {"total": 1, "resultados": []}

def test_offset_no_teto_responde_200(cliente_medico: TestClient) -> None:
    assert buscar(cliente_medico, "lombar", offset=1_000_000) == {"total": 0, "resultados": []}

def test_limite_padrao_e_20(cliente_medico: TestClient) -> None:
    paciente_id = criar_paciente(cliente_medico)
    for _ in range(21):
        criar_laudo(cliente_medico, paciente_id, "Paciente com dor lombar persistente.")

    corpo = buscar(cliente_medico, "lombar")

    assert (corpo["total"], len(corpo["resultados"])) == (21, 20)

def ids_de(corpo: dict[str, Any]) -> list[int]:
    return [resultado["consultation_id"] for resultado in corpo["resultados"]]

def test_nome_do_paciente_acha_os_laudos_dele_so_no_escopo_do_medico(
    cliente_medico: TestClient, cliente_outro_medico: TestClient
) -> None:
    paciente_id = criar_paciente(cliente_medico, "Helena Prado")
    do_medico = criar_laudo(cliente_medico, paciente_id, "Paciente com dor lombar persistente.")
    criar_laudo(cliente_outro_medico, paciente_id, "Retorno com tosse seca.")

    corpo = buscar(cliente_medico, "helena")

    assert corpo["total"] == 1
    assert ids_de(corpo) == [do_medico]
    assert corpo["resultados"][0]["paciente_nome"] == "Helena Prado"

def test_nome_de_um_paciente_nao_traz_laudo_de_outra_ficha(cliente_medico: TestClient) -> None:
    helena, bruno = criar_paciente(cliente_medico, "Helena Prado"), criar_paciente(cliente_medico, "Bruno Lima")
    da_helena = criar_laudo(cliente_medico, helena, "Paciente com dor lombar persistente.")
    criar_laudo(cliente_medico, bruno, "Paciente com dor lombar persistente.")

    for termo in ("helena", "prado", "hele"):
        corpo = buscar(cliente_medico, termo)
        assert (corpo["total"], ids_de(corpo)) == (1, [da_helena])

def test_nome_e_conteudo_casam_juntos(cliente_medico: TestClient) -> None:
    helena, bruno = criar_paciente(cliente_medico, "Helena Prado"), criar_paciente(cliente_medico, "Bruno Lima")
    lombar_da_helena = criar_laudo(cliente_medico, helena, "Paciente com dor lombar persistente.")
    criar_laudo(cliente_medico, helena, "Retorno com tosse seca.")
    criar_laudo(cliente_medico, bruno, "Paciente com dor lombar persistente.")

    corpo = buscar(cliente_medico, "helena lomb")

    assert (corpo["total"], ids_de(corpo)) == (1, [lombar_da_helena])

def test_acerto_so_pelo_nome_traz_o_comeco_do_texto_sem_marcador(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico, "Helena Prado"), "Paciente com dor lombar persistente.")

    trecho = trecho_de(cliente_medico, "helena")

    assert trecho.startswith("Paciente com dor lombar")
    assert MARCADORES.findall(trecho) == []

@pytest.mark.parametrize(
    "laudo, termo, marcada",
    [
        ("Mantida a prescrição de dipirona.", "prescri", "prescrição"),
        ("Queixa de náuseas pela manhã.", "nau", "náuseas"),
        ("Hipertensão controlada.", "hipert", "Hipertensão"),
    ],
)
def test_ultima_palavra_vale_como_comeco_de_palavra(
    cliente_medico: TestClient, laudo: str, termo: str, marcada: str
) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), laudo)

    assert f"[[{marcada}]]" in trecho_de(cliente_medico, termo)

def test_so_a_ultima_palavra_vale_como_comeco(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Queixa de náuseas tratada com dipirona.")

    assert buscar(cliente_medico, "nau dipirona")["total"] == 0
    assert buscar(cliente_medico, "dipirona nau")["total"] == 1

def test_ultima_palavra_curta_fica_inteira(cliente_medico: TestClient) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Dor lombar ha 120 dias.")

    assert buscar(cliente_medico, "lombar 12")["total"] == 0
    assert buscar(cliente_medico, "lombar 120")["total"] == 1

@pytest.mark.parametrize(
    "termo",
    ["pres'cri", "dor & lombar", "lombar | x", "!lombar", "lomb:*", "(lombar", "lombar\\", "lomb'", "a:* & b", "dor'||'x"],
)
def test_operador_de_tsquery_no_termo_nao_vira_erro(cliente_medico: TestClient, termo: str) -> None:
    criar_laudo(cliente_medico, criar_paciente(cliente_medico), "Paciente com dor lombar persistente.")

    corpo = buscar(cliente_medico, termo)

    assert corpo["total"] == len(corpo["resultados"])

@pytest.mark.parametrize(
    "termo, esperado",
    [
        ("prescri", ("", "prescri")),
        ("  dor lomb  ", ("dor", "lomb")),
        ("dor lo", ("dor lo", None)),
        ("lom%", ("lom%", None)),
        ("lomb_r", ("lomb_r", None)),
        ("pós-operatório", ("pós-", "operatório")),
        ("dor'||'x", ("dor'||'x", None)),
        ("%%%", ("%%%", None)),
    ],
)
def test_separar_prefixo(termo: str, esperado: tuple[str, str | None]) -> None:
    assert separar_prefixo(termo) == esperado

@pytest.mark.parametrize(
    "bruto, limpo",
    [
        ("com [[dor]] forte", "com [[dor]] forte"),
        ("**[[Dor]]** forte", "[[Dor]] forte"),
        ("<img src=x onerror=alert(1)> [[dor]]", "[[dor]]"),
        ("</div>[[dor]]", "[[dor]]"),
        ("<!-- nota --> [[dor]]", "[[dor]]"),
        ("[[dor]] <img src=x", "[[dor]] img src=x"),
        ("<[[img]] src=x", "[[img]] src=x"),
        ("Pressao < 120 e [[dor]]", "Pressao < 120 e [[dor]]"),
        ("Glicemia <100 e [[dor]]", "Glicemia <100 e [[dor]]"),
        ("FC > 80 e [[dor]]", "FC > 80 e [[dor]]"),
        ("# Titulo\n## Outro\n- item\n[[dor]]", "Titulo Outro item [[dor]]"),
        ("-5 graus e [[dor]]", "-5 graus e [[dor]]"),
        ("`[[dor]]`\n\n  em   repouso  ", "[[dor]] em repouso"),
        ("", ""),
    ],
)
def test_limpar_trecho(bruto: str, limpo: str) -> None:
    assert limpar_trecho(bruto) == limpo
