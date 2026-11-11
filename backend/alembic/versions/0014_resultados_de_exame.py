from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0014"
down_revision: Union[str, Sequence[str], None] = "0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# o mesmo teto do laudo: acima de cerca de 1 MB de léxicos o to_tsvector falha, e a gravação do resultado falharia junto
EXPRESSAO_DA_BUSCA = (
    "setweight(to_tsvector('public.medvoice_pt'::regconfig, coalesce(titulo, '')), 'A') || "
    "setweight(to_tsvector('public.medvoice_pt'::regconfig, left(coalesce(texto, ''), 100000)), 'B')"
)

def upgrade() -> None:
    op.create_table(
        "exam_results",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("paciente_id", sa.Integer(), sa.ForeignKey("patients.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "exam_request_item_id",
            sa.Integer(),
            sa.ForeignKey("exam_request_items.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("origem", sa.String(20), nullable=False),
        sa.Column("enviado_por_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("titulo", sa.String(200), nullable=True),
        sa.Column("nome_original", sa.String(200), nullable=False),
        sa.Column("arquivo", sa.String(64), nullable=False),
        sa.Column("tamanho_bytes", sa.Integer(), nullable=False),
        sa.Column("texto", sa.Text(), nullable=True),
        sa.Column("busca_tsv", postgresql.TSVECTOR(), sa.Computed(EXPRESSAO_DA_BUSCA, persisted=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("origem IN ('medico', 'paciente')", name="ck_exam_results_origem"),
        sa.CheckConstraint("tamanho_bytes > 0", name="ck_exam_results_tamanho_bytes"),
        sa.UniqueConstraint("arquivo", name="exam_results_arquivo_key"),
    )
    op.create_index("ix_exam_results_paciente_id_created_at", "exam_results", ["paciente_id", sa.text("created_at DESC")])
    op.create_index("ix_exam_results_exam_request_item_id", "exam_results", ["exam_request_item_id"])
    op.create_index("ix_exam_results_busca", "exam_results", ["busca_tsv"], postgresql_using="gin")

def downgrade() -> None:
    op.drop_index("ix_exam_results_busca", table_name="exam_results")
    op.drop_index("ix_exam_results_exam_request_item_id", table_name="exam_results")
    op.drop_index("ix_exam_results_paciente_id_created_at", table_name="exam_results")
    op.drop_table("exam_results")
