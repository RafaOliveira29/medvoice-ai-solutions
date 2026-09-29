from sqlalchemy import Column, Integer, String, DateTime, Index, func
from sqlalchemy.orm import relationship
from datetime import datetime
from app.database import Base

class Patient(Base):
    __tablename__ = "patients"

    id = Column(Integer, primary_key=True)
    name = Column(String, index=True)
    age = Column(Integer)
    gender = Column(String)
    email = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    observations = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=datetime.utcnow, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("uq_patients_email_lower", func.lower(email), unique=True, postgresql_where=email.isnot(None)),
    )

    consultas = relationship("Consultation", back_populates="paciente", cascade="all, delete-orphan", passive_deletes=True)
    receitas = relationship("Prescription", back_populates="paciente", cascade="all, delete-orphan", passive_deletes=True)

    @property
    def consultation_count(self) -> int:
        return len(self.consultas)

    @property
    def last_consultation_date(self):
        if not self.consultas:
            return None
        return max(c.data for c in self.consultas)
