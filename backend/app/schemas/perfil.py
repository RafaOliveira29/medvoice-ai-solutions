from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from app.models.enums import Papel
from app.schemas.admin import Email, Nome
from app.schemas.auth import Senha
from app.schemas.patient import OptionalText

# lista fechada: hash, versão do token e contadores de login nunca saem por aqui
class PerfilResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str
    phone: Optional[str]
    role: Papel
    specialty: Optional[str]
    specialty_nome: Optional[str]
    crm: Optional[str]

# CRM, especialidade e papel são do administrador: mandados aqui, são recusados, e não ignorados
class PerfilUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Nome
    email: Email
    phone: OptionalText = Field(None, max_length=20)
    senha_atual: Optional[Senha] = None
