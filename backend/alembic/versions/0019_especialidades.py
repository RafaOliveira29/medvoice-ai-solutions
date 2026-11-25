from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0019"
down_revision: Union[str, Sequence[str], None] = "0018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ESPECIALIDADES_INICIAIS = (
    ("clinica_geral", "Clínica geral"),
    ("cardiologia", "Cardiologia"),
    ("dermatologia", "Dermatologia"),
    ("ginecologia", "Ginecologia"),
    ("neurologia", "Neurologia"),
    ("ortopedia", "Ortopedia"),
    ("pediatria", "Pediatria"),
    ("psiquiatria", "Psiquiatria"),
)

def lista_sql(valores: Sequence[str]) -> str:
    return ", ".join(f"'{valor}'" for valor in valores)

def upgrade() -> None:
    especialidades = op.create_table(
        "specialties",
        sa.Column("code", sa.String(30), primary_key=True),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("code ~ '^[a-z0-9_]+$'", name="ck_specialties_code"),
    )
    op.create_index("uq_specialties_name_lower", "specialties", [sa.text("lower(name)")], unique=True)
    op.bulk_insert(especialidades, [{"code": code, "name": name} for code, name in ESPECIALIDADES_INICIAIS])
    op.drop_constraint("ck_users_specialty", "users", type_="check")
    op.create_foreign_key(
        "fk_users_specialty", "users", "specialties", ["specialty"], ["code"], ondelete="RESTRICT"
    )

def downgrade() -> None:
    # o CHECK antigo só conhece as 8 iniciais: uma especialidade criada depois sumiria sem ninguém decidir o destino dela;
    # nomes trocados e inativações das 8 se perdem, porque a lista fixa não guarda nem uma coisa nem outra
    codigos = [code for code, _ in ESPECIALIDADES_INICIAIS]
    criadas_depois = op.get_bind().execute(
        sa.text(f"SELECT count(*) FROM specialties WHERE code NOT IN ({lista_sql(codigos)})")
    ).scalar_one()
    if criadas_depois:
        raise RuntimeError(
            f"Há {criadas_depois} especialidade(s) criada(s) depois da 0019: ela só desce depois que forem apagadas à mão."
        )
    op.drop_constraint("fk_users_specialty", "users", type_="foreignkey")
    op.create_check_constraint("ck_users_specialty", "users", f"specialty IN ({lista_sql(codigos)})")
    op.drop_index("uq_specialties_name_lower", table_name="specialties")
    op.drop_table("specialties")
