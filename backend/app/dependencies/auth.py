from typing import Callable, Optional
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer, OAuth2PasswordBearer
from sqlalchemy.orm import Session
from app.database import get_db
from app.exceptions import ForbiddenError
from app.models.enums import Papel
from app.schemas.auth import CurrentUser, SessaoDeOnboarding
from app.services.auth import AuthService

# sem auto_error: o token ausente cai no mesmo 401 (corpo e mensagem) dos outros casos
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)
# o mesmo cabeçalho lido de novo: só existe para o Swagger mostrar uma caixa onde colar um token pronto
bearer_colado = HTTPBearer(auto_error=False)

def token_da_requisicao(
    token: Optional[str] = Depends(oauth2_scheme),
    colado: Optional[HTTPAuthorizationCredentials] = Depends(bearer_colado),
) -> Optional[str]:
    return token or (colado.credentials if colado else None)

def get_current_user(token: Optional[str] = Depends(token_da_requisicao), db: Session = Depends(get_db)) -> CurrentUser:
    return AuthService(db).autenticar_por_token(token)

def get_onboarding_session(
    token: Optional[str] = Depends(token_da_requisicao), db: Session = Depends(get_db)
) -> SessaoDeOnboarding:
    return AuthService(db).autenticar_onboarding(token)

def require_role(*papeis: Papel) -> Callable[[CurrentUser], CurrentUser]:
    def dependency(usuario: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if usuario.role not in papeis:
            raise ForbiddenError()
        return usuario
    return dependency

qualquer_papel = require_role(Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE, Papel.ADMINISTRADOR)
atendimento_required = require_role(Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE)
require_medico = require_role(Papel.MEDICO)
require_recepcionista = require_role(Papel.RECEPCIONISTA)
require_paciente = require_role(Papel.PACIENTE)
require_staff = require_role(Papel.MEDICO, Papel.RECEPCIONISTA)
require_clinico = require_role(Papel.MEDICO, Papel.PACIENTE)
require_admin = require_role(Papel.ADMINISTRADOR)
# o cadastro do paciente (nome, contato) é administrativo; o prontuário dele segue fora do alcance do administrador
require_cadastro = require_role(Papel.MEDICO, Papel.RECEPCIONISTA, Papel.ADMINISTRADOR)
require_exclusao_de_ficha = require_role(Papel.MEDICO, Papel.ADMINISTRADOR)
