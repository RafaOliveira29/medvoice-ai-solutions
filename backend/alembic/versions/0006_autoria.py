from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0006"
down_revision: Union[str, Sequence[str], None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABELAS = ("consultations", "prescriptions")
EMAIL_DO_MEDICO_LEGADO = "medico.legado@medvoice.local"
MEDICO_LEGADO = f"role = 'medico' AND lower(email) = '{EMAIL_DO_MEDICO_LEGADO}'"

def upgrade() -> None:
    # três tempos: a coluna nasce nula, recebe o dono e só então vira NOT NULL — criar direto NOT NULL falha com linhas
    for tabela in TABELAS:
        op.add_column(tabela, sa.Column("medico_id", sa.Integer(), nullable=True))

    # registro existente sem médico ativo para receber: o dono vira uma conta inativa, criada aqui para a revisão não
    # depender de script rodado à mão
    op.execute(
        f"""
        INSERT INTO users (name, email, role, specialty, crm, is_active)
        SELECT 'Médico Legado', '{EMAIL_DO_MEDICO_LEGADO}', 'medico', 'clinica_geral', 'LEGADO', false
        WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'medico' AND is_active)
          AND (EXISTS (SELECT 1 FROM consultations) OR EXISTS (SELECT 1 FROM prescriptions))
          AND NOT EXISTS (SELECT 1 FROM users WHERE {MEDICO_LEGADO})
        """
    )

    for tabela in TABELAS:
        op.execute(
            f"""
            UPDATE {tabela} SET medico_id = COALESCE(
                (SELECT min(id) FROM users WHERE role = 'medico' AND is_active),
                (SELECT id FROM users WHERE {MEDICO_LEGADO})
            )
            WHERE medico_id IS NULL
            """
        )
        op.alter_column(tabela, "medico_id", existing_type=sa.Integer(), nullable=False)
        op.create_foreign_key(f"{tabela}_medico_id_fkey", tabela, "users", ["medico_id"], ["id"], ondelete="RESTRICT")
        op.create_index(f"ix_{tabela}_medico_id_data", tabela, ["medico_id", sa.text("data DESC")])

def downgrade() -> None:
    # a autoria se perde: um novo upgrade atribui tudo ao primeiro médico ativo (o pg_dump anterior guarda a original)
    for tabela in TABELAS:
        op.drop_index(f"ix_{tabela}_medico_id_data", table_name=tabela)
        op.drop_constraint(f"{tabela}_medico_id_fkey", tabela, type_="foreignkey")
        op.drop_column(tabela, "medico_id")

    op.execute(f"DELETE FROM users WHERE {MEDICO_LEGADO} AND NOT is_active AND password_hash IS NULL")
