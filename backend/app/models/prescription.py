from sqlalchemy import Column, Integer, SmallInteger, String, DateTime, ForeignKey, Index, Text, Table, func
from sqlalchemy.orm import relationship
from app.database import Base
from app.utils.datetime import agora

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
    medico_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    data = Column(DateTime(timezone=True), default=agora, server_default=func.now())
    titulo = Column(String)
    conteudo = Column(Text)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (Index("ix_prescriptions_medico_id_data", medico_id, data.desc()),)

    paciente = relationship("Patient", back_populates="receitas")
    medico = relationship("User")
    consultas = relationship(
        "Consultation",
        secondary=consultation_prescriptions,
        back_populates="receitas",
    )
    itens = relationship(
        "PrescriptionItem",
        back_populates="receita",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="(PrescriptionItem.ordem, PrescriptionItem.id)",
    )

    @property
    def medico_nome(self) -> str:
        return self.medico.name

    @property
    def medico_crm(self) -> str | None:
        return self.medico.crm

class PrescriptionItem(Base):
    __tablename__ = "prescription_items"

    id = Column(Integer, primary_key=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False)
    ordem = Column(SmallInteger, nullable=False)
    medicamento = Column(String(200), nullable=False)
    posologia = Column(String(500), nullable=False)

    __table_args__ = (Index("ix_prescription_items_prescription_id_ordem", prescription_id, ordem),)

    receita = relationship("Prescription", back_populates="itens")
