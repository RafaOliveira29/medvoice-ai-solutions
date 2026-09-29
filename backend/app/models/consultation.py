from sqlalchemy import Column, Integer, String, DateTime, Enum, ForeignKey, Text, func
from sqlalchemy.orm import relationship
from datetime import datetime
from app.database import Base
from app.models.enums import StatusConsulta
from app.models.prescription import consultation_prescriptions

class Consultation(Base):
    __tablename__ = "consultations"

    id = Column(Integer, primary_key=True)
    paciente_id = Column(Integer, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False)
    data = Column(DateTime(timezone=True), default=datetime.utcnow, server_default=func.now())
    audio_path = Column(String, nullable=True)
    transcricao = Column(Text, nullable=True)
    laudo = Column(Text, nullable=True)
    status = Column(
        Enum(
            StatusConsulta,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_consultations_status",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        default=StatusConsulta.PENDENTE,
    )
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    paciente = relationship("Patient", back_populates="consultas")
    receitas = relationship(
        "Prescription",
        secondary=consultation_prescriptions,
        back_populates="consultas",
    )
