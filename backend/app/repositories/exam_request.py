from typing import Optional
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload
from app.models.exam_request import ExamRequest

class ExamRequestRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_by_id(self, exam_request_id: int) -> Optional[ExamRequest]:
        return self.db.get(ExamRequest, exam_request_id)

    def get_by_paciente_id(self, paciente_id: int) -> list[ExamRequest]:
        return list(
            self.db.scalars(
                select(ExamRequest)
                .where(ExamRequest.paciente_id == paciente_id)
                .options(selectinload(ExamRequest.exames), selectinload(ExamRequest.medico))
                .order_by(ExamRequest.data.desc(), ExamRequest.id.desc())
            )
        )

    def create(self, exam_request: ExamRequest) -> ExamRequest:
        self.db.add(exam_request)
        return self.save(exam_request)

    def save(self, exam_request: ExamRequest) -> ExamRequest:
        self.db.commit()
        self.db.refresh(exam_request)
        return exam_request

    def delete(self, exam_request: ExamRequest) -> None:
        self.db.delete(exam_request)
        self.db.commit()
