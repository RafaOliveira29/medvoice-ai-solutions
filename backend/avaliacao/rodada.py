import json
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Optional
from avaliacao.cota import Cota
from avaliacao.metricas import medir

CASOS = Path(__file__).resolve().parent / "casos.json"

@dataclass(frozen=True)
class Geracao:
    laudo: str
    bruto: Any
    verificacao: Optional[dict[str, Any]] = None

Gerador = Callable[[dict[str, Any]], Geracao]

def carregar_casos(ids: Optional[list[str]] = None) -> list[dict[str, Any]]:
    casos = json.loads(CASOS.read_text(encoding="utf-8"))
    if ids is None:
        return casos
    escolhidos = [caso for caso in casos if caso["id"] in ids]
    if len(escolhidos) != len(set(ids)):
        raise ValueError("Caso desconhecido na lista de ids.")
    return escolhidos

def executar(
    casos: list[dict[str, Any]],
    geradores: dict[str, Gerador],
    cota: Cota,
    saida: Path,
    intervalo_segundos: float = 0,
    dormir: Callable[[float], None] = time.sleep,
) -> list[dict[str, Any]]:
    cota.conferir_rodada(len(casos) * len(geradores))
    saida.mkdir(parents=True, exist_ok=True)
    resultados: list[dict[str, Any]] = []
    for nome_do_prompt, gerar in geradores.items():
        for caso in casos:
            if resultados:
                dormir(intervalo_segundos)
            # conta antes de sair: uma chamada que falha também gasta a cota do Gemini
            cota.registrar_chamada()
            resultado: dict[str, Any] = {"caso": caso["id"], "prompt": nome_do_prompt, "falha": None}
            try:
                geracao = gerar(caso)
            except Exception as erro:
                # só o tipo: a mensagem de um erro da biblioteca pode repetir trecho da requisição
                resultado["falha"] = type(erro.__cause__ or erro).__name__
                resultado.update(medir(None, caso))
            else:
                resultado.update(medir(geracao.laudo, caso))
                resultado["verificacao"] = geracao.verificacao
                resultado["laudo"] = geracao.laudo
                resultado["bruto"] = geracao.bruto
            resultados.append(resultado)
            (saida / "resultados.json").write_text(json.dumps(resultados, ensure_ascii=False, indent=2), encoding="utf-8")
    return resultados

def resumir(resultados: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    resumo: dict[str, dict[str, Any]] = {}
    for nome_do_prompt in dict.fromkeys(resultado["prompt"] for resultado in resultados):
        do_prompt = [resultado for resultado in resultados if resultado["prompt"] == nome_do_prompt]
        gerados = [resultado for resultado in do_prompt if resultado["falha"] is None]
        verificados = [resultado for resultado in gerados if resultado.get("verificacao") is not None]
        resumo[nome_do_prompt] = {
            "casos": len(do_prompt),
            "falhas": len(do_prompt) - len(gerados),
            "formato_valido": sum(resultado["formato_valido"] for resultado in do_prompt),
            "fatos_cobertos": sum(resultado["fatos_cobertos"] for resultado in gerados),
            "fatos_total": sum(resultado["fatos_total"] for resultado in gerados),
            "casos_com_invencao": sum(bool(resultado["invencoes"]) for resultado in gerados),
            "invencoes": sum(len(resultado["invencoes"]) for resultado in gerados),
            "ausencias_respeitadas": sum(resultado["ausencias_respeitadas"] for resultado in gerados),
            "ausencias_total": sum(resultado["ausencias_total"] for resultado in gerados),
            "casos_com_numero_sem_apoio": sum(bool(resultado["numeros_sem_apoio"]) for resultado in gerados),
            "casos_com_falso_alarme_de_numero": sum(bool(resultado["numeros_falso_alarme"]) for resultado in gerados),
            "casos_com_numero_a_revisar": sum(bool(resultado["numeros_a_revisar"]) for resultado in gerados),
            "verificados": len(verificados),
            "verificacao_aprovada": sum(resultado["verificacao"]["apoiado"] for resultado in verificados),
        }
    return resumo
