from collections.abc import Callable
from datetime import timedelta
from typing import Optional
from sqlalchemy.orm import Session
from app.exceptions import AuthenticationError, NotFoundError
from app.models.auth_token import AuthToken
from app.models.enums import TipoToken
from app.repositories.auth_token import AuthTokenRepository
from app.repositories.user import UserRepository
from app.utils.datetime import agora
from app.utils.security import gerar_token, hash_token

# regra de segurança, não ajuste de ambiente: por isso no código, e não no .env
TTL_POR_TIPO = {
    TipoToken.PRIMEIRO_ACESSO: timedelta(hours=48),
    TipoToken.RESET_SENHA: timedelta(minutes=30),
}
# uma só mensagem para inexistente, usado, invalidado, expirado e tipo errado: dizer qual falhou orientaria um atacante
MENSAGEM_LINK_INVALIDO = "Link inválido ou expirado."
MENSAGEM_USUARIO_NAO_ENCONTRADO = "Usuário não encontrado."

class AuthTokenService:
    def __init__(self, db: Session):
        self.repository = AuthTokenRepository(db)
        self.users = UserRepository(db)

    def gerar(self, user_id: int, tipo: TipoToken, criado_por: Optional[int]) -> str:
        token = gerar_token()
        try:
            # a trava no usuário serializa dois gerar simultâneos: sem ela, nenhum veria o pendente do outro
            if not self.users.travar(user_id):
                raise NotFoundError(MENSAGEM_USUARIO_NAO_ENCONTRADO)
            momento = agora()
            self.repository.invalidar_pendentes(user_id, tipo, momento)
            self.repository.criar(
                AuthToken(
                    user_id=user_id,
                    tipo=tipo,
                    token_hash=hash_token(token),
                    expira_em=momento + TTL_POR_TIPO[tipo],
                    criado_por_user_id=criado_por,
                )
            )
            self.repository.confirmar()
        except Exception:
            self.repository.desfazer()
            raise
        return token

    def espiar(self, token: str, tipo: TipoToken) -> AuthToken:
        auth_token = self.repository.buscar_pendente(hash_token(token), tipo, agora())
        if auth_token is None:
            raise AuthenticationError(MENSAGEM_LINK_INVALIDO)
        return auth_token

    # o efeito roda na mesma transação e não pode commitar sozinho: se ele falhar, o rollback devolve o token a pendente
    def consumir(self, token: str, tipo: TipoToken, efeito: Callable[[int], None]) -> int:
        momento = agora()
        try:
            auth_token = self.repository.buscar_pendente_para_consumo(hash_token(token), tipo, momento)
            if auth_token is None:
                raise AuthenticationError(MENSAGEM_LINK_INVALIDO)
            user_id = auth_token.user_id
            self.repository.marcar_usado(auth_token, momento)
            efeito(user_id)
            self.repository.confirmar()
        except Exception:
            self.repository.desfazer()
            raise
        return user_id
