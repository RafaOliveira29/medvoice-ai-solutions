import os
from fastapi import APIRouter, Depends, status, UploadFile, File, BackgroundTasks
from sqlalchemy.orm import Session
from typing import List

from app.database import get_db
from app.dependencies.auth import require_medico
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
from app.utils.file_handler import save_upload_file

router = APIRouter(prefix="/consultations", tags=["consultations"])

UPLOAD_DIR = "uploads/audios"
os.makedirs(UPLOAD_DIR, exist_ok=True)

@router.post("/", response_model=ConsultationResponse, status_code=status.HTTP_201_CREATED)
def create_consultation(
    consultation: ConsultationCreate, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = ConsultationService(db)
    return service.create_consultation(consultation)

@router.get("/", response_model=List[ConsultationResponse])
def read_consultations(usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)):
    service = ConsultationService(db)
    return service.get_all_consultations()

@router.get("/{consultation_id}", response_model=ConsultationResponse)
def read_consultation(
    consultation_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = ConsultationService(db)
    return service.get_consultation_by_id(consultation_id)

@router.get("/{consultation_id}/prescriptions", response_model=List[PrescriptionResponse])
def read_consultation_prescriptions(
    consultation_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = ConsultationService(db)
    consultation = service.get_consultation_by_id(consultation_id)
    return consultation.receitas

@router.put("/{consultation_id}", response_model=ConsultationResponse)
def update_consultation(
    consultation_id: int,
    consultation: ConsultationUpdate,
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
):
    service = ConsultationService(db)
    return service.update_consultation(consultation_id, consultation)

@router.post("/{consultation_id}/audio", response_model=ConsultationResponse)
def upload_audio(
    consultation_id: int,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db)
):
    service = ConsultationService(db)

    consultation = service.get_consultation_by_id(consultation_id)

    file_path = save_upload_file(file, prefix=f"consultation_{consultation_id}", moment=consultation.data)

    update_data = ConsultationInternalUpdate(
        audio_path=file_path,
        status=StatusConsulta.PROCESSANDO
    )
    updated_consultation = service.update_consultation(consultation_id, update_data)

    background_tasks.add_task(process_consultation_in_background, consultation_id)

    return updated_consultation

@router.delete("/{consultation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_consultation(
    consultation_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = ConsultationService(db)
    service.delete_consultation(consultation_id)
