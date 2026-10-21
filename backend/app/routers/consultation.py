from fastapi import APIRouter, Depends, status, UploadFile, File, BackgroundTasks
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from typing import List

from app.database import get_db
from app.dependencies.auth import require_medico
from app.dependencies.paginacao import Paginacao, paginacao
from app.models.enums import StatusConsulta
from app.schemas.auth import CurrentUser
from app.schemas.consultation import (
    ConsultationCreate,
    ConsultationInternalUpdate,
    ConsultationResponse,
    ConsultationUpdate,
)
from app.schemas.prescription import PrescriptionResponse
from app.services.consultation import ConsultationService, process_consultation_in_background
from app.utils.file_handler import save_upload_file, tipo_do_audio

router = APIRouter(prefix="/consultations", tags=["consultations"])

@router.post("/", response_model=ConsultationResponse, status_code=status.HTTP_201_CREATED)
def create_consultation(
    consultation: ConsultationCreate, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = ConsultationService(db)
    return service.create_consultation(consultation, usuario)

@router.get("/", response_model=List[ConsultationResponse])
def read_consultations(
    pagina: Paginacao = Depends(paginacao),
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
):
    service = ConsultationService(db)
    return service.get_consultations_by_medico(usuario, pagina.limit, pagina.offset)

@router.get("/{consultation_id}", response_model=ConsultationResponse)
def read_consultation(
    consultation_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = ConsultationService(db)
    return service.get_consultation_by_id(consultation_id, usuario)

@router.get("/{consultation_id}/prescriptions", response_model=List[PrescriptionResponse])
def read_consultation_prescriptions(
    consultation_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = ConsultationService(db)
    consultation = service.get_consultation_by_id(consultation_id, usuario)
    return consultation.receitas

@router.put("/{consultation_id}", response_model=ConsultationResponse)
def update_consultation(
    consultation_id: int,
    consultation: ConsultationUpdate,
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
):
    service = ConsultationService(db)
    return service.update_consultation(consultation_id, consultation, usuario)

@router.post("/{consultation_id}/audio", response_model=ConsultationResponse)
def upload_audio(
    consultation_id: int,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db)
):
    service = ConsultationService(db)

    # o dono é conferido antes de gravar: um upload recusado não deixa arquivo órfão no disco
    service.get_consultation_to_edit(consultation_id, usuario)

    nome_do_arquivo = save_upload_file(file)

    update_data = ConsultationInternalUpdate(
        audio_path=nome_do_arquivo,
        status=StatusConsulta.PROCESSANDO,
        erro_detalhe=None,
    )
    updated_consultation = service.update_consultation(consultation_id, update_data, usuario)

    background_tasks.add_task(process_consultation_in_background, consultation_id)

    return updated_consultation

@router.get("/{consultation_id}/audio", response_class=FileResponse)
def read_audio(
    consultation_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> FileResponse:
    caminho = ConsultationService(db).arquivo_de_audio(consultation_id, usuario)
    # gravação de consulta: nenhum cache de navegador ou de proxy pode guardar
    return FileResponse(caminho, media_type=tipo_do_audio(caminho), headers={"Cache-Control": "no-store"})

@router.delete("/{consultation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_consultation(
    consultation_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = ConsultationService(db)
    service.delete_consultation(consultation_id, usuario)
