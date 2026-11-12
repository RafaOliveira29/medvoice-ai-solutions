from datetime import datetime
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.models.appointment import Appointment
from app.models.consultation import Consultation
from app.models.enums import Papel, StatusAgendamento, StatusConsulta
from app.models.exam_result import ExamResult
from app.models.patient import Patient
from app.models.user import User

# só contagens: nenhuma consulta daqui seleciona nome, texto ou id de registro
class PainelRepository:
    def __init__(self, db: Session):
        self.db = db

    def contas_por_papel(self) -> list[tuple[Papel, int, int, int]]:
        linhas = self.db.execute(
            select(
                User.role,
                func.count().filter(User.is_active.is_(True)),
                func.count().filter(User.is_active.is_(False)),
                func.count().filter(User.password_hash.is_(None)),
            ).group_by(User.role)
        ).all()
        return [tuple(linha) for linha in linhas]

    def fichas_de_paciente(self) -> tuple[int, int]:
        total, com_acesso = self.db.execute(
            select(func.count(), func.count().filter(Patient.acesso_ativo)).select_from(Patient)
        ).one()
        return total, com_acesso

    def consultas_por_status(self) -> dict[StatusConsulta, int]:
        return dict(self.db.execute(select(Consultation.status, func.count()).group_by(Consultation.status)).all())

    def agendamentos_por_status(self, inicio: datetime, fim: datetime) -> dict[StatusAgendamento, int]:
        return dict(
            self.db.execute(
                select(Appointment.status, func.count())
                .where(Appointment.inicio >= inicio, Appointment.inicio < fim)
                .group_by(Appointment.status)
            ).all()
        )

    def resultados_de_exame(self) -> int:
        return self.db.execute(select(func.count()).select_from(ExamResult)).scalar_one()
