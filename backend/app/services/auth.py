from typing import Optional
import jwt
from sqlalchemy.orm import Session
from app.exceptions import AuthenticationError
from app.repositories.user import UserRepository
from app.schemas.auth import CurrentUser
from app.utils.security import decodificar_token

class AuthService:
    def __init__(self, db: Session):
        self.repository = UserRepository(db)

    def autenticar_por_token(self, token: Optional[str]) -> CurrentUser:
        # uma só mensagem para toda falha: dizer qual checagem falhou orientaria um atacante
        if not token:
            raise AuthenticationError()
        try:
            payload = decodificar_token(token)
            user_id = int(payload["sub"])
        except (jwt.InvalidTokenError, ValueError):
            raise AuthenticationError() from None
        user = self.repository.get_by_id(user_id)
        if user is None or not user.is_active or user.token_version != payload["ver"]:
            raise AuthenticationError()
        return CurrentUser.model_validate(user)
