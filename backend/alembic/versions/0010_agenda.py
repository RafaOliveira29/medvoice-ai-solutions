from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0010"
down_revision: Union[str, Sequence[str], None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STATUS = ("agendado", "confirmado", "realizado", "cancelado", "faltou")
ORIGENS = ("paciente", "recepcao")
STATUS_QUE_OCUPAM = ("agendado", "confirmado")

def lista(valores: Sequence[str]) -> str:
    return ", ".join(repr(valor) for valor in valores)

def upgrade() -> None:
    op.add_column(
        "users", sa.Column("duracao_consulta_min", sa.SmallInteger(), server_default="30", nullable=False)
    )
    op.create_check_constraint("ck_users_duracao_consulta_min", "users", "duracao_consulta_min > 0")

    op.create_table(
        "doctor_schedules",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("medico_id", sa.Integer(), nullable=False),
        sa.Column("dia_semana", sa.SmallInteger(), nullable=False),
        sa.Column("hora_inicio", sa.Time(), nullable=False),
        sa.Column("hora_fim", sa.Time(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["medico_id"], ["users.id"], name="doctor_schedules_medico_id_fkey", ondelete="RESTRICT"
        ),
        sa.CheckConstraint("dia_semana BETWEEN 0 AND 6", name="ck_doctor_schedules_dia_semana"),
        # o almoço é a ausência de janela entre dois turnos: não existe tabela de bloqueios
        sa.CheckConstraint("hora_inicio < hora_fim", name="ck_doctor_schedules_horario"),
    )
    op.create_index("ix_doctor_schedules_medico_id_dia_semana", "doctor_schedules", ["medico_id", "dia_semana"])

    op.create_table(
        "appointments",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("medico_id", sa.Integer(), nullable=False),
        sa.Column("paciente_id", sa.Integer(), nullable=False),
        sa.Column("inicio", sa.DateTime(timezone=True), nullable=False),
        sa.Column("fim", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(20), server_default="agendado", nullable=False),
        sa.Column("origem", sa.String(20), nullable=False),
        sa.Column("observacao", sa.Text(), nullable=True),
        sa.Column("consultation_id", sa.Integer(), nullable=True),
        sa.Column("criado_por_user_id", sa.Integer(), nullable=False),
        sa.Column("cancelado_por_user_id", sa.Integer(), nullable=True),
        sa.Column("cancelado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["medico_id"], ["users.id"], name="appointments_medico_id_fkey", ondelete="RESTRICT"),
        # agendamento não é histórico clínico: o paciente sem consulta nem receita continua excluível
        sa.ForeignKeyConstraint(
            ["paciente_id"], ["patients.id"], name="appointments_paciente_id_fkey", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["consultation_id"], ["consultations.id"], name="appointments_consultation_id_fkey", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["criado_por_user_id"], ["users.id"], name="appointments_criado_por_user_id_fkey", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["cancelado_por_user_id"], ["users.id"], name="appointments_cancelado_por_user_id_fkey", ondelete="RESTRICT"
        ),
        sa.UniqueConstraint("consultation_id", name="uq_appointments_consultation_id"),
        sa.CheckConstraint("fim > inicio", name="ck_appointments_fim_depois_do_inicio"),
        sa.CheckConstraint(f"status IN ({lista(STATUS)})", name="ck_appointments_status"),
        sa.CheckConstraint(f"origem IN ({lista(ORIGENS)})", name="ck_appointments_origem"),
        sa.CheckConstraint("(status = 'cancelado') = (cancelado_em IS NOT NULL)", name="ck_appointments_cancelamento"),
    )
    # parcial de propósito: um índice total impediria reagendar o horário de um agendamento cancelado
    op.create_index(
        "uq_appointments_medico_id_inicio_ativo",
        "appointments",
        ["medico_id", "inicio"],
        unique=True,
        postgresql_where=sa.text(f"status IN ({lista(STATUS_QUE_OCUPAM)})"),
    )
    op.create_index("ix_appointments_paciente_id", "appointments", ["paciente_id"])

def downgrade() -> None:
    op.drop_index("ix_appointments_paciente_id", table_name="appointments")
    op.drop_index("uq_appointments_medico_id_inicio_ativo", table_name="appointments")
    op.drop_table("appointments")
    op.drop_index("ix_doctor_schedules_medico_id_dia_semana", table_name="doctor_schedules")
    op.drop_table("doctor_schedules")
    op.drop_constraint("ck_users_duracao_consulta_min", "users", type_="check")
    op.drop_column("users", "duracao_consulta_min")
