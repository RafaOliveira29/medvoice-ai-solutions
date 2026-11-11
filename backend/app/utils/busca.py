import re
from typing import Optional

PREFIXO_MINIMO = 3
# só letras e dígitos: nenhum operador do to_tsquery (& | ! : ( ) aspas) chega ao banco
ULTIMA_PALAVRA = re.compile(r"[^\W_]+$")

def separar_prefixo(termo: str) -> tuple[str, Optional[str]]:
    texto = termo.strip()
    ultima = ULTIMA_PALAVRA.search(texto)
    if ultima is None or len(ultima.group()) < PREFIXO_MINIMO:
        return texto, None
    return texto[: ultima.start()].strip(), ultima.group()
