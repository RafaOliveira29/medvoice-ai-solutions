from pathlib import Path
from fastapi import APIRouter, Depends, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_medico
from app.models.exam_result import ExamResult
from app.schemas.auth import CurrentUser
from app.schemas.exam_result import ExamResultResponse
from app.services.exam_result import ExamResultService

router = APIRouter(prefix="/exam-results", tags=["exam-results"])

def resposta_do_pdf(caminho: Path, exam_result_id: int) -> FileResponse:
    # resultado de exame: baixado, nunca aberto como página nem guardado em cache
    return FileResponse(
        caminho,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="resultado-exame-{exam_result_id}.pdf"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )

@router.get("/{exam_result_id}", response_model=ExamResultResponse)
def read_exam_result(
    exam_result_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> ExamResult:
    return ExamResultService(db).get_exam_result_by_id(exam_result_id, usuario)

@router.get("/{exam_result_id}/arquivo", response_class=FileResponse)
def read_exam_result_file(
    exam_result_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> FileResponse:
    caminho = ExamResultService(db).arquivo_do_resultado(exam_result_id, usuario)
    return resposta_do_pdf(caminho, exam_result_id)

@router.delete("/{exam_result_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_exam_result(
    exam_result_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> None:
    ExamResultService(db).excluir(exam_result_id, usuario)
