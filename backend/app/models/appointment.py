from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import relationship
from app.database import Base
from app.models.enums import OrigemAgendamento, StatusAgendamento
from app.utils.datetime import agora

class Appointment(Base):
    __tablename__ = "appointments"

    id = Column(Integer, primary_key=True)
    medico_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    paciente_id = Column(Integer, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False)
    inicio = Column(DateTime(timezone=True), nullable=False)
    fim = Column(DateTime(timezone=True), nullable=False)
    status = Column(
        Enum(
            StatusAgendamento,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_appointments_status",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=False,
        default=StatusAgendamento.AGENDADO,
        server_default=StatusAgendamento.AGENDADO.value,
    )
    origem = Column(
        Enum(
            OrigemAgendamento,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_appointments_origem",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=False,
    )
    observacao = Column(Text, nullable=True)
    consultation_id = Column(Integer, ForeignKey("consultations.id", ondelete="SET NULL"), nullable=True)
    criado_por_user_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    cancelado_por_user_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    cancelado_em = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=agora, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        UniqueConstraint("consultation_id", name="uq_appointments_consultation_id"),
        CheckConstraint("fim > inicio", name="ck_appointments_fim_depois_do_inicio"),
        CheckConstraint("(status = 'cancelado') = (cancelado_em IS NOT NULL)", name="ck_appointments_cancelamento"),
        Index(
            "uq_appointments_medico_id_inicio_ativo",
            medico_id,
            inicio,
            unique=True,
            postgresql_where=text("status IN ('agendado', 'confirmado')"),
        ),
        Index("ix_appointments_paciente_id", paciente_id),
    )

    medico = relationship("User", foreign_keys=[medico_id])
    paciente = relationship("Patient")
