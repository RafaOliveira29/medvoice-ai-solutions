from typing import Annotated, Optional
from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from app.models.enums import Especialidade, Papel
from app.utils.security import LIMITE_BCRYPT_BYTES, TAMANHO_MINIMO_SENHA, senha_cabe_no_bcrypt

def _cabe_no_bcrypt(senha: str) -> str:
    if not senha_cabe_no_bcrypt(senha):
        raise ValueError(f"A senha deve ter no máximo {LIMITE_BCRYPT_BYTES} bytes (letras acentuadas ocupam 2).")
    return senha

Senha = Annotated[
    str,
    Field(min_length=TAMANHO_MINIMO_SENHA, max_length=LIMITE_BCRYPT_BYTES),
    AfterValidator(_cabe_no_bcrypt),
]

class CurrentUser(BaseModel):
    model_config = ConfigDict(from_attributes=True, frozen=True)

    id: int
    name: str
    email: str
    role: Papel
    specialty: Optional[Especialidade] = None
    patient_id: Optional[int] = None

class SessaoDeOnboarding(BaseModel):
    model_config = ConfigDict(frozen=True)

    user_id: int
    link_id: int

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    usuario: CurrentUser

class TrocaSenhaRequest(BaseModel):
    senha_atual: str
    nova_senha: Senha

class EsqueciSenhaRequest(BaseModel):
    email: str = Field(..., pattern=r"^\S+@\S+\.\S+$", max_length=100)

class RedefinirSenhaRequest(BaseModel):
    nova_senha: Senha

class MensagemResponse(BaseModel):
    mensagem: str
