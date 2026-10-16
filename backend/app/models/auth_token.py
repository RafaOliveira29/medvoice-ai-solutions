from sqlalchemy import CHAR, CheckConstraint, Column, DateTime, Enum, ForeignKey, Index, Integer, UniqueConstraint, func
from app.database import Base
from app.models.enums import TipoToken
from app.utils.datetime import agora

class AuthToken(Base):
    __tablename__ = "auth_tokens"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    tipo = Column(
        Enum(
            TipoToken,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_auth_tokens_tipo",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=False,
    )
    token_hash = Column(CHAR(64), nullable=False)
    expira_em = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    invalidado_em = Column(DateTime(timezone=True), nullable=True)
    criado_por_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=agora, server_default=func.now())

    __table_args__ = (
        UniqueConstraint("token_hash", name="uq_auth_tokens_token_hash"),
        CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="ck_auth_tokens_token_hash_sha256"),
        Index("ix_auth_tokens_user_id_tipo_created_at", user_id, tipo, created_at.desc()),
        Index(
            "ix_auth_tokens_pendentes_expira_em",
            expira_em,
            postgresql_where=used_at.is_(None) & invalidado_em.is_(None),
        ),
    )
