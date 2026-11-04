from sqlalchemy import CheckConstraint, Column, Date, Integer, String, DateTime, Enum, ForeignKey, Index, Text, func
from sqlalchemy.orm import relationship
from app.database import Base
from app.models.enums import CausaErroProcessamento, OrigemConsulta, StatusConsulta
from app.models.prescription import consultation_prescriptions
from app.utils.datetime import agora

class Consultation(Base):
    __tablename__ = "consultations"

    id = Column(Integer, primary_key=True)
    paciente_id = Column(Integer, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False)
    medico_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    data = Column(DateTime(timezone=True), default=agora, server_default=func.now())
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
    liberado_em = Column(DateTime(timezone=True), nullable=True)
    erro_detalhe = Column(
        Enum(
            CausaErroProcessamento,
            native_enum=False,
            length=30,
            create_constraint=True,
            name="ck_consultations_erro_detalhe",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=True,
    )
    origem = Column(
        Enum(
            OrigemConsulta,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_consultations_origem",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=False,
        default=OrigemConsulta.IA_LOCAL,
        server_default=OrigemConsulta.IA_LOCAL.value,
    )
    titulo = Column(String(120), nullable=True)
    clinica_origem = Column(String(120), nullable=True)
    medico_externo = Column(String(120), nullable=True)
    data_documento = Column(Date, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("ix_consultations_medico_id_data", medico_id, data.desc()),
        CheckConstraint(
            "origem <> 'importado' OR (audio_path IS NULL AND laudo IS NOT NULL AND titulo IS NOT NULL "
            "AND clinica_origem IS NOT NULL AND data_documento IS NOT NULL)",
            name="ck_consultations_importado",
        ),
    )

    paciente = relationship("Patient", back_populates="consultas")
    medico = relationship("User")
    receitas = relationship(
        "Prescription",
        secondary=consultation_prescriptions,
        back_populates="consultas",
    )
