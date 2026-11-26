from datetime import time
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

    # sem commit: a troca da grade e a da duração saem juntas no commit do service
    def substituir(self, medico_id: int, janelas: list[tuple[int, time, time]]) -> None:
        self.db.query(DoctorSchedule).filter(DoctorSchedule.medico_id == medico_id).delete(synchronize_session=False)
        self.db.add_all(
            DoctorSchedule(medico_id=medico_id, dia_semana=dia, hora_inicio=inicio, hora_fim=fim)
            for dia, inicio, fim in janelas
        )
        self.db.flush()
