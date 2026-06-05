from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Text, Table
from sqlalchemy.orm import relationship
from datetime import datetime
from app.database import Base

consultation_prescriptions = Table(
    "consultation_prescriptions",
    Base.metadata,
    Column("consultation_id", Integer, ForeignKey("consultations.id"), primary_key=True),
    Column("prescription_id", Integer, ForeignKey("prescriptions.id"), primary_key=True),
)

class Prescription(Base):
    __tablename__ = "prescriptions"

    id = Column(Integer, primary_key=True, index=True)
    paciente_id = Column(Integer, ForeignKey("patients.id"))
    data = Column(DateTime, default=datetime.utcnow)
    titulo = Column(String)
    conteudo = Column(Text)

    paciente = relationship("Patient", back_populates="receitas")
    consultas = relationship(
        "Consultation",
        secondary=consultation_prescriptions,
        back_populates="receitas",
    )
