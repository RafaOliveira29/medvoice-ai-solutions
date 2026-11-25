from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, SmallInteger, String, func
from sqlalchemy.orm import relationship
from app.database import Base
from app.utils.datetime import agora

class ExamRequest(Base):
    __tablename__ = "exam_requests"

    id = Column(Integer, primary_key=True)
    paciente_id = Column(Integer, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False)
    medico_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    consultation_id = Column(Integer, ForeignKey("consultations.id", ondelete="SET NULL"), nullable=True)
    data = Column(DateTime(timezone=True), nullable=False, default=agora, server_default=func.now())
    indicacao_clinica = Column(String(1000), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("ix_exam_requests_paciente_id_data", paciente_id, data.desc()),
        Index("ix_exam_requests_medico_id_data", medico_id, data.desc()),
    )

    medico = relationship("User")
    exames = relationship(
        "ExamRequestItem",
        back_populates="pedido",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="(ExamRequestItem.ordem, ExamRequestItem.id)",
    )

    @property
    def medico_nome(self) -> str:
        return self.medico.name

    @property
    def medico_crm(self) -> str | None:
        return self.medico.crm

class ExamRequestItem(Base):
    __tablename__ = "exam_request_items"

    id = Column(Integer, primary_key=True)
    exam_request_id = Column(Integer, ForeignKey("exam_requests.id", ondelete="CASCADE"), nullable=False)
    ordem = Column(SmallInteger, nullable=False)
    descricao = Column(String(200), nullable=False)

    __table_args__ = (Index("ix_exam_request_items_exam_request_id_ordem", exam_request_id, ordem),)

    pedido = relationship("ExamRequest", back_populates="exames")
