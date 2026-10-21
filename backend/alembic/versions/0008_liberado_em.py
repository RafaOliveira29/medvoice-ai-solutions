from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0008"
down_revision: Union[str, Sequence[str], None] = "0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# sem preenchimento: não há como saber se um laudo antigo foi revisado, e o rascunho da IA não pode chegar ao paciente
def upgrade() -> None:
    op.add_column("consultations", sa.Column("liberado_em", sa.DateTime(timezone=True), nullable=True))

def downgrade() -> None:
    op.drop_column("consultations", "liberado_em")
