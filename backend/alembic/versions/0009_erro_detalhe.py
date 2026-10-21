from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0009"
down_revision: Union[str, Sequence[str], None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CAUSAS_DE_ERRO = (
    "audio_ilegivel",
    "transcricao",
    "laudo_tempo_esgotado",
    "laudo_cota",
    "laudo",
    "banco",
    "interrompido",
)
CAUSAS_LIST = ", ".join(f"'{causa}'" for causa in CAUSAS_DE_ERRO)

# sem preenchimento: a causa dos erros anteriores nunca foi registrada
def upgrade() -> None:
    op.add_column("consultations", sa.Column("erro_detalhe", sa.String(30), nullable=True))
    op.create_check_constraint("ck_consultations_erro_detalhe", "consultations", f"erro_detalhe IN ({CAUSAS_LIST})")

def downgrade() -> None:
    op.drop_constraint("ck_consultations_erro_detalhe", "consultations", type_="check")
    op.drop_column("consultations", "erro_detalhe")
