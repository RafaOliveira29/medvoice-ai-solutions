from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Index, func
from sqlalchemy.orm import relationship
from app.database import Base
from app.utils.datetime import agora

class Patient(Base):
    __tablename__ = "patients"

    id = Column(Integer, primary_key=True)
    name = Column(String, index=True)
    age = Column(Integer)
    gender = Column(String)
    email = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    observations = Column(String, nullable=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=agora, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("uq_patients_email_lower", func.lower(email), unique=True, postgresql_where=email.isnot(None)),
        Index("uq_patients_user_id", user_id, unique=True, postgresql_where=user_id.isnot(None)),
    )

    user = relationship("User", back_populates="patient")
    consultas = relationship(
        "Consultation",
        back_populates="paciente",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="(Consultation.data.desc(), Consultation.id.desc())",
    )
    receitas = relationship("Prescription", back_populates="paciente", cascade="all, delete-orphan", passive_deletes=True)

    @property
    def consultation_count(self) -> int:
        return len(self.consultas)

    @property
    def last_consultation_date(self):
        if not self.consultas:
            return None
        return max(c.data for c in self.consultas)
