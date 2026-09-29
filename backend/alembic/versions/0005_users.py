from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0005"
down_revision: Union[str, Sequence[str], None] = "0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PAPEIS = ("medico", "recepcionista", "paciente")
ESPECIALIDADES = (
    "clinica_geral",
    "cardiologia",
    "dermatologia",
    "ginecologia",
    "neurologia",
    "ortopedia",
    "pediatria",
    "psiquiatria",
)

def lista_sql(valores: Sequence[str]) -> str:
    return ", ".join(f"'{valor}'" for valor in valores)

def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("email", sa.String(), nullable=False),
        sa.Column("password_hash", sa.String(), nullable=True),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("specialty", sa.String(30), nullable=True),
        sa.Column("crm", sa.String(20), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("token_version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("password_changed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("failed_attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(f"role IN ({lista_sql(PAPEIS)})", name="ck_users_role"),
        sa.CheckConstraint(f"specialty IN ({lista_sql(ESPECIALIDADES)})", name="ck_users_specialty"),
        sa.CheckConstraint(
            "(role = 'medico' AND crm IS NOT NULL AND specialty IS NOT NULL)"
            " OR (role <> 'medico' AND crm IS NULL AND specialty IS NULL)",
            name="ck_users_doctor_fields",
        ),
    )
    op.create_index("uq_users_email_lower", "users", [sa.text("lower(email)")], unique=True)
    op.create_index("uq_users_crm", "users", ["crm"], unique=True, postgresql_where=sa.text("crm IS NOT NULL"))
    op.add_column("patients", sa.Column("user_id", sa.Integer(), nullable=True))
    op.create_foreign_key("patients_user_id_fkey", "patients", "users", ["user_id"], ["id"], ondelete="SET NULL")
    op.create_index(
        "uq_patients_user_id", "patients", ["user_id"], unique=True, postgresql_where=sa.text("user_id IS NOT NULL")
    )

def downgrade() -> None:
    op.drop_index("uq_patients_user_id", table_name="patients")
    op.drop_constraint("patients_user_id_fkey", "patients", type_="foreignkey")
    op.drop_column("patients", "user_id")
    op.drop_index("uq_users_crm", table_name="users")
    op.drop_index("uq_users_email_lower", table_name="users")
    op.drop_table("users")
