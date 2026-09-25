from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Text, Table, func
from sqlalchemy.orm import relationship
from datetime import datetime
from app.database import Base

consultation_prescriptions = Table(
    "consultation_prescriptions",
    Base.metadata,
    Column("consultation_id", Integer, ForeignKey("consultations.id", ondelete="CASCADE"), primary_key=True),
    Column("prescription_id", Integer, ForeignKey("prescriptions.id", ondelete="CASCADE"), primary_key=True),
)

class Prescription(Base):
    __tablename__ = "prescriptions"

    id = Column(Integer, primary_key=True)
    paciente_id = Column(Integer, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False)
    data = Column(DateTime(timezone=True), default=datetime.utcnow, server_default=func.now())
    titulo = Column(String)
    conteudo = Column(Text)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    paciente = relationship("Patient", back_populates="receitas")
    consultas = relationship(
        "Consultation",
        secondary=consultation_prescriptions,
        back_populates="receitas",
    )
