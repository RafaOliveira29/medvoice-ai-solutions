from typing import Iterable, Optional
from sqlalchemy import exists, select
from sqlalchemy.orm import Session, joinedload
from app.models.exam_request import ExamRequestItem
from app.models.exam_result import ExamResult

class ExamResultRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_by_id(self, exam_result_id: int) -> Optional[ExamResult]:
        return self.db.scalars(
            select(ExamResult)
            .where(ExamResult.id == exam_result_id)
            .options(joinedload(ExamResult.enviado_por), joinedload(ExamResult.exame))
        ).first()

    def get_by_paciente_id(self, paciente_id: int) -> list[ExamResult]:
        return list(
            self.db.scalars(
                select(ExamResult)
                .where(ExamResult.paciente_id == paciente_id)
                .options(joinedload(ExamResult.enviado_por), joinedload(ExamResult.exame))
                .order_by(ExamResult.created_at.desc(), ExamResult.id.desc())
            )
        )

    def get_exame(self, exam_request_item_id: int) -> Optional[ExamRequestItem]:
        return self.db.scalars(
            select(ExamRequestItem)
            .where(ExamRequestItem.id == exam_request_item_id)
            .options(joinedload(ExamRequestItem.pedido))
        ).first()

    def existe_para_exames(self, exam_request_item_ids: Iterable[int]) -> bool:
        ids = list(exam_request_item_ids)
        if not ids:
            return False
        return self.db.execute(select(exists().where(ExamResult.exam_request_item_id.in_(ids)))).scalar_one()

    def existe_para_pedido(self, exam_request_id: int) -> bool:
        return self.db.execute(
            select(
                exists()
                .where(ExamResult.exam_request_item_id == ExamRequestItem.id)
                .where(ExamRequestItem.exam_request_id == exam_request_id)
            )
        ).scalar_one()

    def create(self, exam_result: ExamResult) -> ExamResult:
        self.db.add(exam_result)
        self.db.commit()
        return self.get_by_id(exam_result.id)

    def delete(self, exam_result: ExamResult) -> None:
        self.db.delete(exam_result)
        self.db.commit()
