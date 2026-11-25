from typing import Annotated
from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints
from app.utils.codigo import codigo_do_nome

CodigoEspecialidade = Annotated[str, StringConstraints(strip_whitespace=True, max_length=30, pattern=r"^[a-z0-9_]+$")]

def _gera_codigo(nome: str) -> str:
    if not codigo_do_nome(nome):
        raise ValueError("O nome precisa ter ao menos uma letra ou um número.")
    return nome

NomeEspecialidade = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60), AfterValidator(_gera_codigo)
]

# o código nasce do nome e nunca vem do corpo: mandado aqui, é recusado
class SpecialtyWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: NomeEspecialidade

class SpecialtyResponse(BaseModel):
    code: str
    name: str
    is_active: bool
    medicos_ativos: int
    medicos: int
