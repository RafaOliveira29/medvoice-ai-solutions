from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STATUS_CONSULTA = ("pendente", "processando", "finalizada", "erro_processamento")
STATUS_LIST = ", ".join(f"'{status}'" for status in STATUS_CONSULTA)
STATUS_LIST_IN_LITERAL = STATUS_LIST.replace("'", "''")
STATUS_TEXT = ", ".join(STATUS_CONSULTA)

def upgrade() -> None:
    # status desconhecido não é reescrito aqui: aborta e a transação desfaz tudo
    op.execute(
        f"""
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM consultations WHERE status IS NOT NULL AND status NOT IN ({STATUS_LIST})
            ) THEN
                RAISE EXCEPTION 'Há consultas com status fora do vocabulário ({STATUS_TEXT}). A restrição não foi criada e nada foi alterado.'
                    USING HINT = 'Liste com SELECT id, status FROM consultations WHERE status NOT IN ({STATUS_LIST_IN_LITERAL}), corrija à mão e rode o upgrade de novo.';
            END IF;
        END $$;
        """
    )
    op.alter_column("consultations", "status", type_=sa.String(20), existing_type=sa.String())
    op.create_check_constraint("ck_consultations_status", "consultations", f"status IN ({STATUS_LIST})")

def downgrade() -> None:
    op.drop_constraint("ck_consultations_status", "consultations", type_="check")
    op.alter_column("consultations", "status", type_=sa.String(), existing_type=sa.String(20))
