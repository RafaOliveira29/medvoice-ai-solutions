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
JANELA_DO_LIMITE = timedelta(hours=1)

class LimiteDeLinksAtingido(Exception):
    pass

class AuthTokenService:
    def __init__(self, db: Session):
        self.repository = AuthTokenRepository(db)
        self.users = UserRepository(db)

    def gerar(
        self, user_id: int, tipo: TipoToken, criado_por: Optional[int], limite_por_hora: Optional[int] = None
    ) -> str:
        token = gerar_token()
        try:
            # a trava no usuário serializa dois gerar simultâneos: sem ela, nenhum veria o pendente do outro
            if not self.users.travar(user_id):
                raise NotFoundError(MENSAGEM_USUARIO_NAO_ENCONTRADO)
            momento = agora()
            # contado dentro da trava: pedidos simultâneos não passam juntos pelo limite
            if limite_por_hora is not None and (
                self.repository.contar_desde(user_id, tipo, momento - JANELA_DO_LIMITE) >= limite_por_hora
            ):
                raise LimiteDeLinksAtingido()
            self.repository.invalidar_pendentes(user_id, tipo, momento)
            self.repository.criar(
                AuthToken(
                    user_id=user_id,
                    tipo=tipo,
                    token_hash=hash_token(token),
                    expira_em=momento + TTL_POR_TIPO[tipo],
                    criado_por_user_id=criado_por,
                    created_at=momento,
                )
            )
            self.repository.confirmar()
        except Exception:
            self.repository.desfazer()
            raise
        return token

    def espiar(self, token: str, tipo: TipoToken) -> AuthToken:
        return self._existente(self.repository.buscar_pendente(hash_token(token), tipo, agora()))

    def espiar_link(self, link_id: int, user_id: int, tipo: TipoToken) -> AuthToken:
        return self._existente(self.repository.buscar_link(link_id, user_id, tipo, agora()))

    def consumir(self, token: str, tipo: TipoToken, efeito: Callable[[int], None]) -> int:
        try:
            pendente = self.espiar(token, tipo)
        except AuthenticationError:
            self.repository.desfazer()
            raise
        return self.consumir_link(pendente.id, pendente.user_id, tipo, efeito)

    # o efeito roda na mesma transação e não pode commitar sozinho: se ele falhar, o rollback devolve o token a pendente
    def consumir_link(self, link_id: int, user_id: int, tipo: TipoToken, efeito: Callable[[int], None]) -> int:
        try:
            # a conta antes do link, na mesma ordem do gerar: um reenvio simultâneo ao consumo não vira deadlock
            # conta inativa é link inválido: nada é gravado, e a resposta não conta que a conta foi inativada
            if not self.users.travar_ativa(user_id):
                raise AuthenticationError(MENSAGEM_LINK_INVALIDO)
            momento = agora()
            auth_token = self._existente(self.repository.buscar_link_para_consumo(link_id, user_id, tipo, momento))
            self.repository.marcar_usado(auth_token, momento)
            efeito(user_id)
            self.repository.confirmar()
        except Exception:
            self.repository.desfazer()
            raise
        return user_id

    @staticmethod
    def _existente(auth_token: Optional[AuthToken]) -> AuthToken:
        if auth_token is None:
            raise AuthenticationError(MENSAGEM_LINK_INVALIDO)
        return auth_token
