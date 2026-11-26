from typing import Optional
from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, Enum, ForeignKey, Index, Integer, SmallInteger, String, and_, exists, func, true
from sqlalchemy.orm import column_property, relationship
from app.database import Base
from app.models.doctor_schedule import DoctorSchedule
from app.models.enums import Papel
from app.utils.datetime import agora

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    email = Column(String, nullable=False)
    password_hash = Column(String, nullable=True)
    # calculado no SELECT: a tela do administrador sabe se a senha existe sem o hash chegar à resposta
    tem_senha = column_property(password_hash.isnot(None))
    role = Column(
        Enum(
            Papel,
            native_enum=False,
            length=20,
            create_constraint=True,
            name="ck_users_role",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=False,
    )
    specialty = Column(
        String(30), ForeignKey("specialties.code", name="fk_users_specialty", ondelete="RESTRICT"), nullable=True
    )
    crm = Column(String(20), nullable=True)
    phone = Column(String(20), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True, server_default=true())
    token_version = Column(Integer, nullable=False, default=1, server_default="1")
    password_changed_at = Column(DateTime(timezone=True), nullable=True)
    failed_attempts = Column(Integer, nullable=False, default=0, server_default="0")
    locked_until = Column(DateTime(timezone=True), nullable=True)
    duracao_consulta_min = Column(SmallInteger, nullable=False, default=30, server_default="30")
    created_at = Column(DateTime(timezone=True), nullable=False, default=agora, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        CheckConstraint(
            "(role = 'medico' AND crm IS NOT NULL AND specialty IS NOT NULL)"
            " OR (role <> 'medico' AND crm IS NULL AND specialty IS NULL)",
            name="ck_users_doctor_fields",
        ),
        CheckConstraint("duracao_consulta_min > 0", name="ck_users_duracao_consulta_min"),
        Index("uq_users_email_lower", func.lower(email), unique=True),
        Index("uq_users_crm", crm, unique=True, postgresql_where=crm.isnot(None)),
    )

    # adiado: só a lista do administrador pede (com undefer); as demais respostas leem com uma consulta à parte
    sem_horario = column_property(
        and_(role == Papel.MEDICO, ~exists().where(DoctorSchedule.medico_id == id).correlate_except(DoctorSchedule)),
        deferred=True,
    )

    patient = relationship("Patient", back_populates="user", uselist=False, passive_deletes=True)
    especialidade = relationship("Specialty")

    @property
    def patient_id(self) -> Optional[int]:
        return self.patient.id if self.patient else None

    @property
    def specialty_nome(self) -> Optional[str]:
        return self.especialidade.name if self.especialidade else None
