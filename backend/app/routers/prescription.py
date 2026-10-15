from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from typing import List

from app.database import get_db
from app.dependencies.auth import require_medico
from app.dependencies.paginacao import Paginacao, paginacao
from app.schemas.auth import CurrentUser
from app.schemas.prescription import (
    PrescriptionResponse,
    PrescriptionDetailResponse,
    PrescriptionCreate,
    PrescriptionUpdate,
)
from app.services.prescription import PrescriptionService

router = APIRouter(prefix="/prescriptions", tags=["prescriptions"])

@router.post("/", response_model=PrescriptionDetailResponse, status_code=status.HTTP_201_CREATED)
def create_prescription(
    prescription: PrescriptionCreate, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = PrescriptionService(db)
    return service.create_prescription(prescription, usuario)

@router.get("/", response_model=List[PrescriptionResponse])
def read_prescriptions(
    pagina: Paginacao = Depends(paginacao),
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
):
    service = PrescriptionService(db)
    return service.get_prescriptions_by_medico(usuario, pagina.limit, pagina.offset)

@router.get("/{prescription_id}", response_model=PrescriptionDetailResponse)
def read_prescription(
    prescription_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = PrescriptionService(db)
    return service.get_prescription_by_id(prescription_id, usuario)

@router.put("/{prescription_id}", response_model=PrescriptionDetailResponse)
def update_prescription(
    prescription_id: int,
    prescription: PrescriptionUpdate,
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
):
    service = PrescriptionService(db)
    return service.update_prescription(prescription_id, prescription, usuario)

@router.delete("/{prescription_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_prescription(
    prescription_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = PrescriptionService(db)
    service.delete_prescription(prescription_id, usuario)
