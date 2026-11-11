import argparse
import os
import sys
from pathlib import Path
from typing import Any, Optional, Sequence

# roda por caminho (python backend/scripts/avaliar_laudo.py), fora do pacote: o app precisa estar no sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from avaliacao.cota import Cota, CotaEsgotada, arquivo_padrao
from avaliacao.rodada import Geracao, Gerador, carregar_casos, executar, resumir

def gerador_antigo() -> Gerador:
    from avaliacao.prompt_antigo import gerar_laudo_antigo

    def gerar(caso: dict[str, Any]) -> Geracao:
        texto = gerar_laudo_antigo(caso["transcricao"], caso["paciente"])
        return Geracao(laudo=texto, bruto=texto)

    return gerar

def gerador_novo() -> Gerador:
    from app.services.report.laudo_gerado import montar_texto
    from app.services.report.llm_service import LLMReportService
    from app.services.report.verificacao import verificar

    servico = LLMReportService()

    def gerar(caso: dict[str, Any]) -> Geracao:
        laudo = servico.gerar_estruturado(caso["transcricao"], {"name": caso["paciente"]})
        verificacao = verificar(laudo, caso["transcricao"], caso["paciente"])
        return Geracao(laudo=montar_texto(laudo), bruto=laudo.model_dump(), verificacao=verificacao.model_dump())

    return gerar

def tabela(resumo: dict[str, dict[str, Any]]) -> str:
    linhas = ["| Métrica | " + " | ".join(resumo) + " |", "| --- |" + " --- |" * len(resumo)]
    metricas = [
        ("Falhas da chamada", lambda r: f"{r['falhas']}/{r['casos']}"),
        ("Formato válido (4 seções)", lambda r: f"{r['formato_valido']}/{r['casos']}"),
        ("Fatos esperados cobertos", lambda r: f"{r['fatos_cobertos']}/{r['fatos_total']}"),
        ("Casos com invenção", lambda r: f"{r['casos_com_invencao']} ({r['invencoes']} termos)"),
        ("Ausência declarada onde devia", lambda r: f"{r['ausencias_respeitadas']}/{r['ausencias_total']}"),
        ("Casos com número sem apoio", lambda r: str(r["casos_com_numero_sem_apoio"])),
        ("Casos com falso alarme de número", lambda r: str(r["casos_com_falso_alarme_de_numero"])),
        ("Casos com número a revisar", lambda r: str(r["casos_com_numero_a_revisar"])),
        ("Verificação aprovada", lambda r: f"{r['verificacao_aprovada']}/{r['verificados']}" if r["verificados"] else "—"),
    ]
    for nome, valor in metricas:
        linhas.append(f"| {nome} | " + " | ".join(valor(r) for r in resumo.values()) + " |")
    return "\n".join(linhas)

def main(argumentos: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Compara o prompt antigo do laudo com o novo em transcrições fictícias.")
    parser.add_argument("--prompt", choices=["antigo", "novo", "ambos"], default="ambos")
    parser.add_argument("--casos", help="ids separados por vírgula (padrão: todos)")
    parser.add_argument("--intervalo", type=float, default=7.0, help="segundos entre chamadas")
    parser.add_argument("--saida", type=Path, default=Path(os.environ.get("TEMP", ".")) / "mv-avaliacao-laudo")
    parser.add_argument("--so-saldo", action="store_true", help="mostra o saldo da cota sem chamar o Gemini")
    opcoes = parser.parse_args(argumentos)

    cota = Cota(arquivo_padrao())
    if opcoes.so_saldo:
        print(f"Cota: {cota.usadas()} usadas, {cota.restantes()} restantes de {cota.limite}.")
        return 0

    casos = carregar_casos(opcoes.casos.split(",") if opcoes.casos else None)
    nomes = ["antigo", "novo"] if opcoes.prompt == "ambos" else [opcoes.prompt]
    try:
        cota.conferir_rodada(len(casos) * len(nomes))
    except CotaEsgotada as erro:
        print(erro)
        return 1

    fabricas = {"antigo": gerador_antigo, "novo": gerador_novo}
    geradores = {nome: fabricas[nome]() for nome in nomes}
    resultados = executar(casos, geradores, cota, opcoes.saida, opcoes.intervalo)
    print(tabela(resumir(resultados)))
    print(f"\nCota: {cota.usadas()} usadas, {cota.restantes()} restantes. Detalhes em {opcoes.saida / 'resultados.json'}.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
