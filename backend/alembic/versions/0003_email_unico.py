from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.execute("UPDATE patients SET email = NULL WHERE btrim(email) = ''")
    # dado de paciente não se descarta numa migração: com duplicata, aborta e a transação desfaz tudo
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM patients WHERE email IS NOT NULL GROUP BY lower(email) HAVING count(*) > 1
            ) THEN
                RAISE EXCEPTION 'Há pacientes com o mesmo e-mail (sem diferenciar maiúsculas). O índice único não foi criado e nada foi alterado.'
                    USING HINT = 'Liste as duplicatas com SELECT lower(email), array_agg(id ORDER BY id) FROM patients WHERE email IS NOT NULL GROUP BY 1 HAVING count(*) > 1, corrija os e-mails à mão e rode o upgrade de novo.';
            END IF;
        END $$;
        """
    )
    op.create_index(
        "uq_patients_email_lower",
        "patients",
        [sa.text("lower(email)")],
        unique=True,
        postgresql_where=sa.text("email IS NOT NULL"),
    )

def downgrade() -> None:
    op.drop_index("uq_patients_email_lower", table_name="patients")
