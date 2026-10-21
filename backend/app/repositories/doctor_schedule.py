from sqlalchemy.orm import Session
from app.models.doctor_schedule import DoctorSchedule

class DoctorScheduleRepository:
    def __init__(self, db: Session):
        self.db = db

    def janelas_do_medico(self, medico_id: int) -> list[DoctorSchedule]:
        return (
            self.db.query(DoctorSchedule)
            .filter(DoctorSchedule.medico_id == medico_id)
            .order_by(DoctorSchedule.dia_semana, DoctorSchedule.hora_inicio)
            .all()
        )
