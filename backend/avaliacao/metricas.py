from typing import Optional
from app.services.report.laudo_gerado import TITULOS
from app.services.report.verificacao import normalizar, numeros

# o prompt antigo mandava "deixar vago ou não mencionar": qualquer uma destas formas conta como ausência declarada
FRASES_DE_AUSENCIA = ("nao informado", "nao mencionado", "nao relatado", "nao referido", "nao especificado", "nao citado")

CHAVES_DOS_TITULOS = {
    "identificacao": "identifica",
    "queixa_principal": "queixa",
    "historia": "historia",
    "conduta": "conduta",
}

def secoes_do_texto(laudo: str) -> dict[str, str]:
    secoes: dict[str, str] = {}
    for parte in laudo.split("### "):
        if not parte.strip():
            continue
        titulo, _, conteudo = parte.partition("\n")
        titulo = normalizar(titulo)
        campo = next((campo for campo, chave in CHAVES_DOS_TITULOS.items() if chave in titulo), None)
        if campo is not None:
            secoes[campo] = conteudo.strip()
    return secoes

def formato_valido(laudo: str) -> bool:
    secoes = secoes_do_texto(laudo)
    return set(secoes) == set(TITULOS) and all(secoes.values())

def _aparece(texto_normalizado: str, termo: str) -> bool:
    return f" {normalizar(termo)}" in f" {texto_normalizado}"

def fatos_cobertos(laudo: str, fatos: list[list[str]]) -> int:
    texto = normalizar(laudo)
    return sum(any(_aparece(texto, alternativa) for alternativa in fato) for fato in fatos)

def invencoes(laudo: str, proibidos: list[str]) -> list[str]:
    texto = normalizar(laudo)
    return [termo for termo in proibidos if _aparece(texto, termo)]

def ausencias_respeitadas(laudo: str, secoes_sem_informacao: list[str]) -> int:
    secoes = secoes_do_texto(laudo)
    respeitadas = 0
    for campo in secoes_sem_informacao:
        texto = normalizar(secoes.get(campo, ""))
        if not texto or any(frase in texto for frase in FRASES_DE_AUSENCIA):
            respeitadas += 1
    return respeitadas

def numeros_sem_apoio(laudo: str, transcricao: str) -> list[str]:
    corpo = "\n".join(secoes_do_texto(laudo).values()) or laudo
    da_transcricao = set(numeros(transcricao))
    return [numero for numero in numeros(corpo) if numero not in da_transcricao]

def classificar_numeros(sem_apoio: list[str], equivalentes: dict[str, str]) -> tuple[list[str], list[str]]:
    falsos_alarmes = [numero for numero in sem_apoio if numero in equivalentes]
    a_revisar = [numero for numero in sem_apoio if numero not in equivalentes]
    return falsos_alarmes, a_revisar

def medir(laudo: Optional[str], caso: dict) -> dict:
    if laudo is None:
        return {"formato_valido": False}
    sem_apoio = numeros_sem_apoio(laudo, caso["transcricao"])
    falsos_alarmes, a_revisar = classificar_numeros(sem_apoio, caso["equivalentes"])
    return {
        "formato_valido": formato_valido(laudo),
        "fatos_cobertos": fatos_cobertos(laudo, caso["fatos"]),
        "fatos_total": len(caso["fatos"]),
        "invencoes": invencoes(laudo, caso["proibidos"]),
        "ausencias_respeitadas": ausencias_respeitadas(laudo, caso["nao_informado"]),
        "ausencias_total": len(caso["nao_informado"]),
        "numeros_sem_apoio": sem_apoio,
        "numeros_falso_alarme": falsos_alarmes,
        "numeros_a_revisar": a_revisar,
    }
