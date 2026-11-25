from typing import Annotated, Optional
from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_medico
from app.dependencies.paginacao import LIMITE_MAXIMO
from app.routers.consultation import LIMITE_PADRAO_DA_BUSCA, OFFSET_MAXIMO_DA_BUSCA
from app.schemas.auth import CurrentUser
from app.schemas.consultation import TermoDaBusca
from app.schemas.exam_result import BuscaResultadosDeExameResponse, ExamResultResponse
from app.services.exam_result import ExamResultService
from app.utils.documento import resposta_do_pdf

router = APIRouter(prefix="/exam-results", tags=["exam-results"])

def nome_do_resultado(exam_result_id: int) -> str:
    return f"resultado-exame-{exam_result_id}.pdf"

# antes de /{exam_result_id}: declarada depois, "busca" casaria como id e a rota responderia 422
@router.get("/busca", response_model=BuscaResultadosDeExameResponse)
def search_exam_results(
    termo: Annotated[TermoDaBusca, Query()],
    paciente_id: Optional[int] = Query(None),
    limit: int = Query(LIMITE_PADRAO_DA_BUSCA, ge=1, le=LIMITE_MAXIMO),
    offset: int = Query(0, ge=0, le=OFFSET_MAXIMO_DA_BUSCA),
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
) -> BuscaResultadosDeExameResponse:
    return ExamResultService(db).buscar(termo, paciente_id, limit, offset, usuario)

@router.get("/{exam_result_id}", response_model=ExamResultResponse)
def read_exam_result(
    exam_result_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> ExamResultResponse:
    return ExamResultService(db).ver_pela_equipe(exam_result_id, usuario)

@router.get("/{exam_result_id}/arquivo", response_class=FileResponse)
def read_exam_result_file(
    exam_result_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> FileResponse:
    caminho = ExamResultService(db).arquivo_do_resultado(exam_result_id, usuario)
    return resposta_do_pdf(caminho, nome_do_resultado(exam_result_id))

@router.delete("/{exam_result_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_exam_result(
    exam_result_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> None:
    ExamResultService(db).excluir(exam_result_id, usuario)
