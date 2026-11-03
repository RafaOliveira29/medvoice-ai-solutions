from typing import Optional
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import logado_required
from app.models.enums import Especialidade
from app.schemas.auth import CurrentUser
from app.schemas.doctor import DoctorPublicResponse
from app.services.appointment import AppointmentService

router = APIRouter(prefix="/doctors", tags=["doctors"])

@router.get("", response_model=list[DoctorPublicResponse])
def read_doctors(
    specialty: Optional[Especialidade] = None,
    usuario: CurrentUser = Depends(logado_required),
    db: Session = Depends(get_db),
) -> list[DoctorPublicResponse]:
    return AppointmentService(db).medicos_ativos(specialty)
