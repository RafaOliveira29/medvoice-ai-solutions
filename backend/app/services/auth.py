import math
from datetime import timedelta
from typing import Optional
import jwt
from sqlalchemy.orm import Session
from app.exceptions import AccountLockedError, AuthenticationError
from app.models.user import User
from app.repositories.user import UserRepository
from app.schemas.auth import CurrentUser, TokenResponse
from app.utils.datetime import agora
from app.utils.security import criar_access_token, decodificar_token, gerar_token, hash_senha, verificar_senha

LIMITE_TENTATIVAS = 10
DURACAO_BLOQUEIO = timedelta(minutes=5)
MENSAGEM_LOGIN_INVALIDO = "E-mail ou senha inválidos."

# conta inexistente, sem senha ou inativa também paga um bcrypt: a resposta instantânea revelaria quais e-mails existem
HASH_FICTICIO = hash_senha(gerar_token())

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

    def login(self, email: str, senha: str) -> TokenResponse:
        user = self.repository.get_by_email(email)
        if user is None or user.password_hash is None or not user.is_active:
            verificar_senha(senha, HASH_FICTICIO)
            raise AuthenticationError(MENSAGEM_LOGIN_INVALIDO)
        self._barrar_conta_travada(user)
        if not verificar_senha(senha, user.password_hash):
            self.repository.registrar_falha(user.id, LIMITE_TENTATIVAS, agora() + DURACAO_BLOQUEIO)
            raise AuthenticationError(MENSAGEM_LOGIN_INVALIDO)
        if user.failed_attempts:
            self.repository.zerar_falhas(user.id)
        return self._emitir_sessao(user, user.token_version)

    def _barrar_conta_travada(self, user: User) -> None:
        if user.locked_until is None:
            return
        restante = (user.locked_until - agora()).total_seconds()
        if restante > 0:
            raise AccountLockedError(retry_after=max(1, math.ceil(restante)))
        self.repository.zerar_falhas(user.id)

    def _emitir_sessao(self, user: User, token_version: int) -> TokenResponse:
        return TokenResponse(
            access_token=criar_access_token(user.id, token_version),
            usuario=CurrentUser.model_validate(user),
        )
