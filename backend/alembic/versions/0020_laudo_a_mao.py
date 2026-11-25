from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0020"
down_revision: Union[str, Sequence[str], None] = "0019"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.add_column(
        "consultations",
        sa.Column("laudo_a_mao", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_check_constraint(
        "ck_consultations_laudo_a_mao", "consultations", "NOT laudo_a_mao OR origem = 'ia_local'"
    )

def downgrade() -> None:
    # o laudo escrito à mão continua, mas a linha perde a marca e volta a se apresentar como laudo da IA
    op.drop_constraint("ck_consultations_laudo_a_mao", "consultations", type_="check")
    op.drop_column("consultations", "laudo_a_mao")
