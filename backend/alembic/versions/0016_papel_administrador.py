from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0016"
down_revision: Union[str, Sequence[str], None] = "0015"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PAPEIS_ANTES = ("medico", "recepcionista", "paciente")
PAPEIS_DEPOIS = (*PAPEIS_ANTES, "administrador")

def lista_sql(valores: Sequence[str]) -> str:
    return ", ".join(f"'{valor}'" for valor in valores)

def trocar_check(papeis: Sequence[str]) -> None:
    op.drop_constraint("ck_users_role", "users", type_="check")
    op.create_check_constraint("ck_users_role", "users", f"role IN ({lista_sql(papeis)})")

def upgrade() -> None:
    trocar_check(PAPEIS_DEPOIS)

def downgrade() -> None:
    # descer não apaga conta: com administrador no banco, a revisão recusa e quem decide o destino da conta é uma pessoa
    administradores = op.get_bind().execute(sa.text("SELECT count(*) FROM users WHERE role = 'administrador'")).scalar_one()
    if administradores:
        raise RuntimeError(
            f"Há {administradores} conta(s) de administrador: a 0016 só desce depois que elas forem apagadas à mão."
        )
    trocar_check(PAPEIS_ANTES)
