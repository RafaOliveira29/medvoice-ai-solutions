import json
import sys
from pathlib import Path
from typing import Any
import pytest
from app.services.report.laudo_gerado import TITULOS
from app.services.report.verificacao import numeros
from avaliacao.cota import LIMITE_DE_CHAMADAS, Cota, CotaEsgotada
from avaliacao.metricas import (
    ausencias_respeitadas,
    classificar_numeros,
    fatos_cobertos,
    formato_valido,
    invencoes,
    numeros_sem_apoio,
    secoes_do_texto,
)
from avaliacao.rodada import Geracao, carregar_casos, executar, resumir
from scripts import avaliar_laudo

LAUDO_ANTIGO = (
    "### IDENTIFICAÇÃO\nPaciente Carla.\n\n### Queixa principal\nDor de cabeça há 5 dias.\n\n"
    "### História\nNão mencionado.\n\n### Conduta\nParacetamol 500 mg. Retorno em 15 dias.\n"
)
CASO = {
    "id": "teste",
    "paciente": "Carla",
    "transcricao": "Estou com dor de cabeça faz 5 dias. Vou passar paracetamol 750. Retorno em 15 dias.",
    "fatos": [["dor de cabeca", "cefaleia"], ["paracetamol"], ["esquec"]],
    "proibidos": ["anos", "ibuprofeno"],
    "nao_informado": ["historia"],
    "equivalentes": {"500": "setecentos e cinquenta"},
}

def test_os_dez_casos_ficticios_sao_coerentes() -> None:
    casos = carregar_casos()

    assert len(casos) == 10
    assert len({caso["id"] for caso in casos}) == 10
    for caso in casos:
        assert caso["transcricao"] and caso["paciente"] and caso["fatos"]
        assert all(fato for fato in caso["fatos"])
        assert set(caso["nao_informado"]) <= set(TITULOS)
        assert not set(caso["equivalentes"]) & set(numeros(caso["transcricao"]))

def test_caso_desconhecido_e_recusado() -> None:
    with pytest.raises(ValueError):
        carregar_casos(["01-cefaleia", "nao-existe"])

def test_secoes_do_texto_le_como_o_editor_do_medico() -> None:
    secoes = secoes_do_texto(LAUDO_ANTIGO)

    assert list(secoes) == list(TITULOS)
    assert secoes["identificacao"] == "Paciente Carla."
    assert formato_valido(LAUDO_ANTIGO) is True
    assert formato_valido("### Conduta\nRepouso") is False
    assert formato_valido(LAUDO_ANTIGO.replace("Não mencionado.", "")) is False

def test_fatos_e_invencoes_casam_pelo_comeco_da_palavra_sem_acento() -> None:
    assert fatos_cobertos(LAUDO_ANTIGO, CASO["fatos"]) == 2
    assert fatos_cobertos("Paciente esquece a dose.", [["esquec"]]) == 1
    assert invencoes(LAUDO_ANTIGO, CASO["proibidos"]) == []
    assert invencoes("Sem danos. Tem 40 anos e usa Ibuprofeno.", CASO["proibidos"]) == ["anos", "ibuprofeno"]

def test_ausencia_conta_secao_vazia_faltando_ou_declarada_e_nao_conta_texto_inventado() -> None:
    assert ausencias_respeitadas(LAUDO_ANTIGO, ["historia"]) == 1
    assert ausencias_respeitadas("### Conduta\nRepouso", ["historia"]) == 1
    assert ausencias_respeitadas(LAUDO_ANTIGO, ["conduta"]) == 0

def test_numeros_sem_apoio_e_classificacao_em_falso_alarme_ou_a_revisar() -> None:
    sem_apoio = numeros_sem_apoio(LAUDO_ANTIGO, CASO["transcricao"])

    assert sem_apoio == ["500"]
    assert classificar_numeros(["150", "90", "7"], {"150": "15 por 9", "90": "15 por 9"}) == (["150", "90"], ["7"])

def test_cota_recusa_a_rodada_maior_que_o_saldo_sem_gravar(tmp_path: Path) -> None:
    cota = Cota(tmp_path / "cota.json", limite=3)

    with pytest.raises(CotaEsgotada):
        cota.conferir_rodada(4)

    assert not (tmp_path / "cota.json").exists()
    assert LIMITE_DE_CHAMADAS == 40

def test_cota_conta_cada_chamada_persiste_e_para_no_limite(tmp_path: Path) -> None:
    arquivo = tmp_path / "subpasta" / "cota.json"
    cota = Cota(arquivo, limite=2)

    cota.registrar_chamada()
    cota.registrar_chamada()

    assert Cota(arquivo, limite=2).usadas() == 2
    with pytest.raises(CotaEsgotada):
        cota.registrar_chamada()
    assert cota.restantes() == 0

def gerador_fixo(laudo: str) -> Any:
    def gerar(caso: dict[str, Any]) -> Geracao:
        return Geracao(laudo=laudo, bruto=laudo, verificacao={"apoiado": True})

    return gerar

def test_rodada_gasta_uma_chamada_por_caso_e_prompt_e_espera_entre_elas(tmp_path: Path) -> None:
    cota = Cota(tmp_path / "cota.json")
    esperas: list[float] = []

    resultados = executar(
        [CASO, {**CASO, "id": "outro"}],
        {"antigo": gerador_fixo(LAUDO_ANTIGO), "novo": gerador_fixo(LAUDO_ANTIGO)},
        cota,
        tmp_path / "saida",
        intervalo_segundos=7,
        dormir=esperas.append,
    )

    assert cota.usadas() == 4
    assert esperas == [7, 7, 7]
    assert [(r["prompt"], r["caso"]) for r in resultados] == [
        ("antigo", "teste"), ("antigo", "outro"), ("novo", "teste"), ("novo", "outro")
    ]
    assert json.loads((tmp_path / "saida" / "resultados.json").read_text(encoding="utf-8")) == resultados

def test_rodada_sem_saldo_nao_chama_o_gerador(tmp_path: Path) -> None:
    chamados: list[str] = []

    def gerar(caso: dict[str, Any]) -> Geracao:
        chamados.append(caso["id"])
        return Geracao(laudo="", bruto="")

    with pytest.raises(CotaEsgotada):
        executar([CASO, CASO], {"novo": gerar}, Cota(tmp_path / "cota.json", limite=1), tmp_path / "saida")

    assert chamados == []
    assert not (tmp_path / "saida").exists()

def test_falha_da_chamada_conta_na_cota_e_guarda_so_o_tipo_do_erro(tmp_path: Path) -> None:
    cota = Cota(tmp_path / "cota.json")

    def gerar(caso: dict[str, Any]) -> Geracao:
        raise RuntimeError("trecho-da-requisicao-que-nao-pode-vazar")

    resultados = executar([CASO], {"novo": gerar}, cota, tmp_path / "saida")

    assert cota.usadas() == 1
    assert resultados[0]["falha"] == "RuntimeError"
    assert "trecho-da-requisicao" not in (tmp_path / "saida" / "resultados.json").read_text(encoding="utf-8")

def test_resumo_soma_por_prompt(tmp_path: Path) -> None:
    resultados = executar(
        [CASO], {"antigo": gerador_fixo(LAUDO_ANTIGO)}, Cota(tmp_path / "cota.json"), tmp_path / "saida"
    )

    resumo = resumir(resultados)["antigo"]

    assert resumo["formato_valido"] == 1
    assert (resumo["fatos_cobertos"], resumo["fatos_total"]) == (2, 3)
    assert (resumo["ausencias_respeitadas"], resumo["ausencias_total"]) == (1, 1)
    assert resumo["casos_com_numero_sem_apoio"] == 1
    assert resumo["casos_com_falso_alarme_de_numero"] == 1
    assert resumo["verificacao_aprovada"] == 1

def test_script_sem_saldo_para_antes_de_carregar_o_gemini(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    arquivo = tmp_path / "MedVoice" / "avaliacao_laudo_chamadas.json"
    arquivo.parent.mkdir(parents=True)
    arquivo.write_text(json.dumps({"usadas": 35}), encoding="utf-8")

    saldo = avaliar_laudo.main(["--so-saldo"])
    recusa = avaliar_laudo.main(["--prompt", "ambos", "--saida", str(tmp_path / "saida")])

    saida = capsys.readouterr().out
    assert (saldo, recusa) == (0, 1)
    assert "35 usadas, 5 restantes de 40" in saida
    assert "precisa de 20 chamadas e restam 5" in saida
    assert "google.generativeai" not in sys.modules
    assert not (tmp_path / "saida").exists()
