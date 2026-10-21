from sqlalchemy import CheckConstraint, Column, ForeignKey, Index, Integer, SmallInteger, Time
from app.database import Base

class DoctorSchedule(Base):
    __tablename__ = "doctor_schedules"

    id = Column(Integer, primary_key=True)
    medico_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    dia_semana = Column(SmallInteger, nullable=False)
    hora_inicio = Column(Time, nullable=False)
    hora_fim = Column(Time, nullable=False)

    __table_args__ = (
        CheckConstraint("dia_semana BETWEEN 0 AND 6", name="ck_doctor_schedules_dia_semana"),
        CheckConstraint("hora_inicio < hora_fim", name="ck_doctor_schedules_horario"),
        Index("ix_doctor_schedules_medico_id_dia_semana", medico_id, dia_semana),
    )
