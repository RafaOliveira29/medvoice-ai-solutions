import re

TAG_COMPLETA = re.compile(r"</?[a-zA-Z!][^<>]*>")
# o marcador pode cair logo depois do "<" de uma tag cortada pelo fragmento
INICIO_DE_TAG = re.compile(r"<(?=(?:\[\[)?[a-zA-Z/!])")
ENFASE_MARKDOWN = re.compile(r"[*`]")
INICIO_DE_LINHA_MARKDOWN = re.compile(r"^[ \t]*(?:#+[ \t]*|-[ \t]+)", re.MULTILINE)
ESPACOS = re.compile(r"\s+")

# o ts_headline não sanitiza: uma tag com atributos atravessa inteira, e "nunca HTML" depende desta limpeza
def limpar_trecho(trecho: str) -> str:
    texto = TAG_COMPLETA.sub(" ", trecho)
    texto = INICIO_DE_TAG.sub(" ", texto)
    texto = INICIO_DE_LINHA_MARKDOWN.sub("", texto)
    texto = ENFASE_MARKDOWN.sub("", texto)
    return ESPACOS.sub(" ", texto).strip()
