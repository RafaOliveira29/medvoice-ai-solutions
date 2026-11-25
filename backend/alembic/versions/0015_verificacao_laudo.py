from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0015"
down_revision: Union[str, Sequence[str], None] = "0014"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.add_column("consultations", sa.Column("verificacao_laudo", postgresql.JSONB(), nullable=True))

def downgrade() -> None:
    op.drop_column("consultations", "verificacao_laudo")
