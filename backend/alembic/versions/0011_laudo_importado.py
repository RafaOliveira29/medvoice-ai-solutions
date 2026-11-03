from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0011"
down_revision: Union[str, Sequence[str], None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# sem preenchimento: o default classifica as consultas existentes, e quem grava sem conhecer a coluna continua valendo
def upgrade() -> None:
    op.add_column("consultations", sa.Column("origem", sa.String(20), nullable=False, server_default="ia_local"))
    op.add_column("consultations", sa.Column("titulo", sa.String(120), nullable=True))
    op.add_column("consultations", sa.Column("clinica_origem", sa.String(120), nullable=True))
    op.add_column("consultations", sa.Column("medico_externo", sa.String(120), nullable=True))
    op.add_column("consultations", sa.Column("data_documento", sa.Date(), nullable=True))
    op.create_check_constraint("ck_consultations_origem", "consultations", "origem IN ('ia_local', 'importado')")
    op.create_check_constraint(
        "ck_consultations_importado",
        "consultations",
        "origem <> 'importado' OR (audio_path IS NULL AND laudo IS NOT NULL AND titulo IS NOT NULL "
        "AND clinica_origem IS NOT NULL AND data_documento IS NOT NULL)",
    )

def downgrade() -> None:
    op.drop_constraint("ck_consultations_importado", "consultations", type_="check")
    op.drop_constraint("ck_consultations_origem", "consultations", type_="check")
    op.drop_column("consultations", "data_documento")
    op.drop_column("consultations", "medico_externo")
    op.drop_column("consultations", "clinica_origem")
    op.drop_column("consultations", "titulo")
    op.drop_column("consultations", "origem")
