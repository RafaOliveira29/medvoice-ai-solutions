from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0013"
down_revision: Union[str, Sequence[str], None] = "0012"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.create_table(
        "prescription_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "prescription_id", sa.Integer(), sa.ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("ordem", sa.SmallInteger(), nullable=False),
        sa.Column("medicamento", sa.String(200), nullable=False),
        sa.Column("posologia", sa.String(500), nullable=False),
    )
    op.create_index("ix_prescription_items_prescription_id_ordem", "prescription_items", ["prescription_id", "ordem"])

    op.create_table(
        "exam_requests",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("paciente_id", sa.Integer(), sa.ForeignKey("patients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("medico_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column(
            "consultation_id", sa.Integer(), sa.ForeignKey("consultations.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column("data", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("indicacao_clinica", sa.String(1000), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_exam_requests_paciente_id_data", "exam_requests", ["paciente_id", sa.text("data DESC")])
    op.create_index("ix_exam_requests_medico_id_data", "exam_requests", ["medico_id", sa.text("data DESC")])

    op.create_table(
        "exam_request_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "exam_request_id", sa.Integer(), sa.ForeignKey("exam_requests.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("ordem", sa.SmallInteger(), nullable=False),
        sa.Column("descricao", sa.String(200), nullable=False),
    )
    op.create_index("ix_exam_request_items_exam_request_id_ordem", "exam_request_items", ["exam_request_id", "ordem"])

def downgrade() -> None:
    op.drop_index("ix_exam_request_items_exam_request_id_ordem", table_name="exam_request_items")
    op.drop_table("exam_request_items")
    op.drop_index("ix_exam_requests_medico_id_data", table_name="exam_requests")
    op.drop_index("ix_exam_requests_paciente_id_data", table_name="exam_requests")
    op.drop_table("exam_requests")
    op.drop_index("ix_prescription_items_prescription_id_ordem", table_name="prescription_items")
    op.drop_table("prescription_items")
