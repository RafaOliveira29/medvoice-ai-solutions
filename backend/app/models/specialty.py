from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, Index, String, func, true
from app.database import Base
from app.utils.datetime import agora

class Specialty(Base):
    __tablename__ = "specialties"

    # o código nasce do nome e nunca muda: é ele que as contas e a API guardam, e renomear troca só o nome
    code = Column(String(30), primary_key=True)
    name = Column(String(60), nullable=False)
    is_active = Column(Boolean, nullable=False, default=True, server_default=true())
    created_at = Column(DateTime(timezone=True), nullable=False, default=agora, server_default=func.now())

    __table_args__ = (
        CheckConstraint("code ~ '^[a-z0-9_]+$'", name="ck_specialties_code"),
        Index("uq_specialties_name_lower", func.lower(name), unique=True),
    )
