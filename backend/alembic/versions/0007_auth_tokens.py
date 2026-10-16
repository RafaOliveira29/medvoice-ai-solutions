from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0007"
down_revision: Union[str, Sequence[str], None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TIPOS = ("primeiro_acesso", "reset_senha")

def upgrade() -> None:
    op.create_table(
        "auth_tokens",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("tipo", sa.String(20), nullable=False),
        sa.Column("token_hash", sa.CHAR(64), nullable=False),
        sa.Column("expira_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("invalidado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("criado_por_user_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="auth_tokens_user_id_fkey", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["criado_por_user_id"], ["users.id"], name="auth_tokens_criado_por_user_id_fkey", ondelete="SET NULL"
        ),
        sa.UniqueConstraint("token_hash", name="uq_auth_tokens_token_hash"),
        sa.CheckConstraint(f"tipo IN ({', '.join(repr(tipo) for tipo in TIPOS)})", name="ck_auth_tokens_tipo"),
        # o banco recusa guardar o token em claro (base64url de 43 caracteres): só cabe o sha256 em hexadecimal
        sa.CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="ck_auth_tokens_token_hash_sha256"),
    )
    op.create_index(
        "ix_auth_tokens_user_id_tipo_created_at", "auth_tokens", ["user_id", "tipo", sa.text("created_at DESC")]
    )
    op.create_index(
        "ix_auth_tokens_pendentes_expira_em",
        "auth_tokens",
        ["expira_em"],
        postgresql_where=sa.text("used_at IS NULL AND invalidado_em IS NULL"),
    )

def downgrade() -> None:
    op.drop_index("ix_auth_tokens_pendentes_expira_em", table_name="auth_tokens")
    op.drop_index("ix_auth_tokens_user_id_tipo_created_at", table_name="auth_tokens")
    op.drop_table("auth_tokens")
