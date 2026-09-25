from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0002"
down_revision: Union[str, Sequence[str], None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ["patients", "consultations", "prescriptions"]
DATE_COLUMNS = [("patients", "created_at"), ("consultations", "data"), ("prescriptions", "data")]
PK_INDEXES = [("ix_patients_id", "patients"), ("ix_consultations_id", "consultations"), ("ix_prescriptions_id", "prescriptions")]
FOREIGN_KEYS = [
    ("consultations_paciente_id_fkey", "consultations", "patients", "paciente_id"),
    ("prescriptions_paciente_id_fkey", "prescriptions", "patients", "paciente_id"),
    ("consultation_prescriptions_consultation_id_fkey", "consultation_prescriptions", "consultations", "consultation_id"),
    ("consultation_prescriptions_prescription_id_fkey", "consultation_prescriptions", "prescriptions", "prescription_id"),
]

def upgrade() -> None:
    op.execute(
        "DELETE FROM consultation_prescriptions cp USING consultations c "
        "WHERE cp.consultation_id = c.id AND c.paciente_id IS NULL"
    )
    op.execute(
        "DELETE FROM consultation_prescriptions cp USING prescriptions p "
        "WHERE cp.prescription_id = p.id AND p.paciente_id IS NULL"
    )
    op.execute("DELETE FROM consultations WHERE paciente_id IS NULL")
    op.execute("DELETE FROM prescriptions WHERE paciente_id IS NULL")

    op.alter_column("patients", "createdAt", new_column_name="created_at")

    for table, column in DATE_COLUMNS:
        op.alter_column(
            table,
            column,
            type_=sa.DateTime(timezone=True),
            existing_type=sa.DateTime(),
            postgresql_using=f"\"{column}\" AT TIME ZONE 'UTC'",
        )
        op.alter_column(table, column, server_default=sa.func.now())

    op.alter_column("consultations", "paciente_id", existing_type=sa.Integer(), nullable=False)
    op.alter_column("prescriptions", "paciente_id", existing_type=sa.Integer(), nullable=False)

    for name, source, referent, column in FOREIGN_KEYS:
        op.drop_constraint(name, source, type_="foreignkey")
        op.create_foreign_key(name, source, referent, [column], ["id"], ondelete="CASCADE")

    for index, table in PK_INDEXES:
        op.drop_index(index, table_name=table)

    for table in TABLES:
        op.add_column(
            table,
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )

def downgrade() -> None:
    # reverte só o schema: as linhas órfãs apagadas no upgrade não voltam (estão no pg_dump anterior à 0002)
    for table in TABLES:
        op.drop_column(table, "updated_at")

    for index, table in PK_INDEXES:
        op.create_index(index, table, ["id"], unique=False)

    for name, source, referent, column in FOREIGN_KEYS:
        op.drop_constraint(name, source, type_="foreignkey")
        op.create_foreign_key(name, source, referent, [column], ["id"])

    op.alter_column("prescriptions", "paciente_id", existing_type=sa.Integer(), nullable=True)
    op.alter_column("consultations", "paciente_id", existing_type=sa.Integer(), nullable=True)

    for table, column in DATE_COLUMNS:
        op.alter_column(table, column, server_default=None)
        op.alter_column(
            table,
            column,
            type_=sa.DateTime(),
            existing_type=sa.DateTime(timezone=True),
            postgresql_using=f"\"{column}\" AT TIME ZONE 'UTC'",
        )

    op.alter_column("patients", "created_at", new_column_name="createdAt")
