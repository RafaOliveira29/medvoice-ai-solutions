from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from app.schemas.auth import Senha
from app.schemas.patient import OptionalText

class EspiadaDoLinkResponse(BaseModel):
    nome: str
    email_mascarado: str
    expira_em: datetime

class PatientAccessRequest(BaseModel):
    token: str = Field(..., min_length=1, max_length=100)

class OnboardingTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"

class CompletarCadastroRequest(BaseModel):
    age: Optional[int] = Field(None, ge=0, le=150)
    gender: OptionalText = Field(None, min_length=1, max_length=30)
    phone: OptionalText = Field(None, max_length=20)
    observations: OptionalText = Field(None, max_length=1000)

class CadastroDoPacienteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    age: Optional[int]
    gender: Optional[str]
    phone: Optional[str]
    observations: Optional[str]

class DefinirSenhaRequest(BaseModel):
    nova_senha: Senha
