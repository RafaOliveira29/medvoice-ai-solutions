from datetime import date
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import atendimento_required
from app.schemas.auth import CurrentUser
from app.schemas.doctor import DoctorPublicResponse, FreeSlotResponse
from app.schemas.specialty import CodigoEspecialidade
from app.services.appointment import AppointmentService

router = APIRouter(prefix="/doctors", tags=["doctors"])

@router.get("", response_model=list[DoctorPublicResponse])
def read_doctors(
    specialty: Annotated[Optional[CodigoEspecialidade], Query()] = None,
    usuario: CurrentUser = Depends(atendimento_required),
    db: Session = Depends(get_db),
) -> list[DoctorPublicResponse]:
    return AppointmentService(db).medicos_ativos(specialty)

@router.get("/{medico_id}/free-slots", response_model=list[FreeSlotResponse])
def read_free_slots(
    medico_id: int,
    data: date,
    usuario: CurrentUser = Depends(atendimento_required),
    db: Session = Depends(get_db),
) -> list[FreeSlotResponse]:
    return AppointmentService(db).horarios_livres(medico_id, data, usuario)
