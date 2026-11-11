from typing import Any
import pytest
from app.services.report.laudo_gerado import TITULOS, LaudoGerado
from app.services.report.verificacao import numeros, verificar

TRANSCRICAO = (
    "Bom dia, Dona Maria. Estou com dor de cabeça há 3 dias, doutor, e a pressão deu 13 por 8. "
    "Tenho 45 anos. Vou receitar paracetamol 750 miligramas de 8 em 8 horas e pedir um hemograma."
)
NOME = "Maria Lima"

def laudo(**secoes: dict[str, Any]) -> LaudoGerado:
    apoiado = {
        "identificacao": {"texto": "Maria Lima, 45 anos.", "evidencias": ["Tenho 45 anos"]},
        "queixa_principal": {"texto": "Cefaleia há 3 dias.", "evidencias": ["dor de cabeça há 3 dias"]},
        "historia": {"texto": "Pressão de 13 por 8.", "evidencias": ["a pressão deu 13 por 8"]},
        "conduta": {
            "texto": "Paracetamol 750 miligramas de 8 em 8 horas. Hemograma.",
            "evidencias": ["paracetamol 750 miligramas de 8 em 8 horas", "pedir um hemograma"],
        },
    }
    apoiado.update(secoes)
    return LaudoGerado.model_validate(apoiado)

def test_laudo_com_trechos_e_numeros_da_transcricao_fica_apoiado() -> None:
    verificacao = verificar(laudo(), TRANSCRICAO, NOME)

    assert verificacao.model_dump() == {"apoiado": True, "secoes_sem_apoio": [], "numeros_sem_apoio": []}

def test_trecho_que_nao_esta_na_transcricao_deixa_a_secao_sem_apoio() -> None:
    inventado = {"texto": "Hemograma e tomografia.", "evidencias": ["pedir um hemograma", "pedir uma tomografia"]}

    verificacao = verificar(laudo(conduta=inventado), TRANSCRICAO, NOME)

    assert verificacao.apoiado is False
    assert verificacao.secoes_sem_apoio == ["conduta"]

@pytest.mark.parametrize("evidencias", [[], ["   "]], ids=["sem_trecho", "trecho_vazio"])
def test_secao_preenchida_sem_trecho_fica_sem_apoio(evidencias: list[str]) -> None:
    verificacao = verificar(laudo(historia={"texto": "Hipertensa.", "evidencias": evidencias}), TRANSCRICAO, NOME)

    assert verificacao.secoes_sem_apoio == ["historia"]

@pytest.mark.parametrize("texto", ["Não informado.", "nao informado"])
def test_secao_nao_informada_nao_precisa_de_trecho(texto: str) -> None:
    verificacao = verificar(laudo(historia={"texto": texto, "evidencias": []}), TRANSCRICAO, NOME)

    assert verificacao.apoiado is True

def test_identificacao_so_com_o_nome_do_cadastro_nao_precisa_de_trecho_mas_com_mais_dados_precisa() -> None:
    so_nome = verificar(laudo(identificacao={"texto": "Maria Lima.", "evidencias": []}), TRANSCRICAO, NOME)
    com_mais = verificar(
        laudo(identificacao={"texto": "Maria Lima, sexo feminino.", "evidencias": []}), TRANSCRICAO, NOME
    )

    assert so_nome.apoiado is True
    assert com_mais.secoes_sem_apoio == ["identificacao"]

def test_trecho_casa_sem_diferenca_de_acento_maiusculas_e_pontuacao() -> None:
    trecho = {"texto": "Cefaleia há 3 dias.", "evidencias": ["DOR DE CABECA, HA 3 DIAS"]}

    verificacao = verificar(laudo(queixa_principal=trecho), TRANSCRICAO, NOME)

    assert verificacao.apoiado is True

def test_trecho_precisa_casar_palavras_inteiras() -> None:
    pedaco = {"texto": "Cefaleia.", "evidencias": ["or de cabe"]}

    verificacao = verificar(laudo(queixa_principal=pedaco), TRANSCRICAO, NOME)

    assert verificacao.secoes_sem_apoio == ["queixa_principal"]

def test_numero_que_nao_foi_dito_aparece_sem_apoio_uma_vez_e_derruba_o_apoio() -> None:
    dose = {"texto": "Paracetamol 500 mg de 8 em 8 horas, 500 mg.", "evidencias": ["paracetamol 750 miligramas"]}

    verificacao = verificar(laudo(conduta=dose), TRANSCRICAO, NOME)

    assert verificacao.apoiado is False
    assert verificacao.secoes_sem_apoio == []
    assert verificacao.numeros_sem_apoio == ["500"]

def test_pressao_convertida_para_outra_escrita_e_um_falso_alarme_conhecido() -> None:
    convertida = {"texto": "PA 130/80 mmHg.", "evidencias": ["a pressão deu 13 por 8"]}

    verificacao = verificar(laudo(historia=convertida), TRANSCRICAO, NOME)

    assert verificacao.numeros_sem_apoio == ["130", "80"]

def test_numeros_comparam_virgula_ponto_e_zero_a_esquerda() -> None:
    assert numeros("38,5 graus no dia 07, 38.5 de novo e 0 mg") == ["38.5", "7", "0"]

@pytest.mark.parametrize(
    ("texto", "esperado"),
    [("HbA1c de 7,2", ["7.2"]), ("vitamina B12", []), ("vitamina D3", [])],
    ids=["hba1c", "b12", "d3"],
)
def test_digito_dentro_de_sigla_nao_e_numero(texto: str, esperado: list[str]) -> None:
    assert numeros(texto) == esperado

def test_numero_seguido_de_unidade_continua_sendo_numero() -> None:
    assert numeros("500mg 2x ao dia") == ["500", "2"]

def test_sigla_com_digito_nao_vira_numero_sem_apoio() -> None:
    exames = {"texto": "Hemograma, HbA1c, vitamina B12 e vitamina D3.", "evidencias": ["pedir um hemograma"]}

    verificacao = verificar(laudo(conduta=exames), TRANSCRICAO, NOME)

    assert verificacao.numeros_sem_apoio == []

def test_secoes_sem_apoio_seguem_a_ordem_do_laudo() -> None:
    sem_trecho = {"texto": "Algo dito.", "evidencias": []}

    verificacao = verificar(laudo(conduta=sem_trecho, queixa_principal=sem_trecho), TRANSCRICAO, NOME)

    assert verificacao.secoes_sem_apoio == ["queixa_principal", "conduta"]
    assert list(TITULOS).index("queixa_principal") < list(TITULOS).index("conduta")
