from dataclasses import dataclass
from fastapi import Query

LIMITE_PADRAO = 50
LIMITE_MAXIMO = 100

@dataclass(frozen=True)
class Paginacao:
    limit: int
    offset: int

def paginacao(
    limit: int = Query(LIMITE_PADRAO, ge=1, le=LIMITE_MAXIMO), offset: int = Query(0, ge=0)
) -> Paginacao:
    return Paginacao(limit=limit, offset=offset)
