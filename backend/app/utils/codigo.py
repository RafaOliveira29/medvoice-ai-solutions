import re
import unicodedata

TAMANHO_DO_CODIGO = 30

def codigo_do_nome(nome: str) -> str:
    sem_acento = "".join(letra for letra in unicodedata.normalize("NFKD", nome) if not unicodedata.combining(letra))
    return re.sub(r"[^a-z0-9]+", "_", sem_acento.lower()).strip("_")[:TAMANHO_DO_CODIGO].rstrip("_")
