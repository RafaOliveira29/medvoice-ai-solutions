from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0018"
down_revision: Union[str, Sequence[str], None] = "0017"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.add_column("users", sa.Column("phone", sa.String(20), nullable=True))

def downgrade() -> None:
    # descer apagaria o telefone que a própria pessoa cadastrou: com algum gravado, quem decide é uma pessoa
    com_telefone = op.get_bind().execute(sa.text("SELECT count(*) FROM users WHERE phone IS NOT NULL")).scalar_one()
    if com_telefone:
        raise RuntimeError(
            f"Há {com_telefone} conta(s) com telefone: a 0018 só desce depois que eles forem apagados à mão."
        )
    op.drop_column("users", "phone")
