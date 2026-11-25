from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_medico
from app.models.exam_request import ExamRequest
from app.schemas.auth import CurrentUser
from app.schemas.exam_request import ExamRequestCreate, ExamRequestResponse, ExamRequestUpdate
from app.services.exam_request import ExamRequestService

router = APIRouter(prefix="/exam-requests", tags=["exam-requests"])

@router.post("", response_model=ExamRequestResponse, status_code=status.HTTP_201_CREATED)
def create_exam_request(
    dados: ExamRequestCreate, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> ExamRequest:
    return ExamRequestService(db).create_exam_request(dados, usuario)

@router.get("/{exam_request_id}", response_model=ExamRequestResponse)
def read_exam_request(
    exam_request_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> ExamRequest:
    return ExamRequestService(db).get_exam_request_by_id(exam_request_id, usuario)

@router.put("/{exam_request_id}", response_model=ExamRequestResponse)
def update_exam_request(
    exam_request_id: int,
    dados: ExamRequestUpdate,
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
) -> ExamRequest:
    return ExamRequestService(db).update_exam_request(exam_request_id, dados, usuario)

@router.delete("/{exam_request_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_exam_request(
    exam_request_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> None:
    ExamRequestService(db).delete_exam_request(exam_request_id, usuario)
