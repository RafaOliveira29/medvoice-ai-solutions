from typing import Callable, Optional
from fastapi import Depends
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from app.database import get_db
from app.exceptions import ForbiddenError
from app.models.enums import Papel
from app.schemas.auth import CurrentUser
from app.services.auth import AuthService

# sem auto_error: o token ausente cai no mesmo 401 (corpo e mensagem) dos outros casos
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

def get_current_user(
    token: Optional[str] = Depends(oauth2_scheme), db: Session = Depends(get_db)
) -> CurrentUser:
    return AuthService(db).autenticar_por_token(token)

def require_role(*papeis: Papel) -> Callable[[CurrentUser], CurrentUser]:
    def dependency(usuario: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if usuario.role not in papeis:
            raise ForbiddenError()
        return usuario
    return dependency

logado_required = require_role(Papel.MEDICO, Papel.RECEPCIONISTA, Papel.PACIENTE)
require_medico = require_role(Papel.MEDICO)
require_recepcionista = require_role(Papel.RECEPCIONISTA)
require_paciente = require_role(Papel.PACIENTE)
require_staff = require_role(Papel.MEDICO, Papel.RECEPCIONISTA)
require_clinico = require_role(Papel.MEDICO, Papel.PACIENTE)
