from datetime import datetime
from typing import Optional
from sqlalchemy import ColumnElement, Select, func, select, update
from sqlalchemy.orm import Session
from app.models.auth_token import AuthToken
from app.models.enums import TipoToken

class AuthTokenRepository:
    def __init__(self, db: Session):
        self.db = db

    def invalidar_pendentes(self, user_id: int, tipo: TipoToken, momento: datetime) -> None:
        self.db.execute(
            update(AuthToken)
            .where(
                AuthToken.user_id == user_id,
                AuthToken.tipo == tipo,
                AuthToken.used_at.is_(None),
                AuthToken.invalidado_em.is_(None),
            )
            .values(invalidado_em=momento)
            .execution_options(synchronize_session=False)
        )

    def contar_desde(self, user_id: int, tipo: TipoToken, desde: datetime) -> int:
        return self.db.execute(
            select(func.count())
            .select_from(AuthToken)
            .where(AuthToken.user_id == user_id, AuthToken.tipo == tipo, AuthToken.created_at >= desde)
        ).scalar_one()

    def criar(self, auth_token: AuthToken) -> AuthToken:
        self.db.add(auth_token)
        self.db.flush()
        return auth_token

    def buscar_pendente(self, token_hash: str, tipo: TipoToken, momento: datetime) -> Optional[AuthToken]:
        return self.db.execute(
            self._pendente(tipo, momento, AuthToken.token_hash == token_hash)
        ).scalar_one_or_none()

    def buscar_link(self, link_id: int, user_id: int, tipo: TipoToken, momento: datetime) -> Optional[AuthToken]:
        return self.db.execute(self._do_link(link_id, user_id, tipo, momento)).scalar_one_or_none()

    # o consumo concorrente espera o commit do primeiro e reavalia o WHERE na linha nova, que já não está pendente
    def buscar_link_para_consumo(
        self, link_id: int, user_id: int, tipo: TipoToken, momento: datetime
    ) -> Optional[AuthToken]:
        return self.db.execute(self._do_link(link_id, user_id, tipo, momento).with_for_update()).scalar_one_or_none()

    def marcar_usado(self, auth_token: AuthToken, momento: datetime) -> None:
        auth_token.used_at = momento
        self.db.flush()

    def confirmar(self) -> None:
        self.db.commit()

    def desfazer(self) -> None:
        self.db.rollback()

    def _do_link(self, link_id: int, user_id: int, tipo: TipoToken, momento: datetime) -> Select[tuple[AuthToken]]:
        return self._pendente(tipo, momento, AuthToken.id == link_id, AuthToken.user_id == user_id)

    def _pendente(
        self, tipo: TipoToken, momento: datetime, *criterios: ColumnElement[bool]
    ) -> Select[tuple[AuthToken]]:
        return select(AuthToken).where(
            *criterios,
            AuthToken.tipo == tipo,
            AuthToken.used_at.is_(None),
            AuthToken.invalidado_em.is_(None),
            AuthToken.expira_em > momento,
        )
