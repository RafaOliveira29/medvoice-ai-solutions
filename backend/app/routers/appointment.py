from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_recepcionista, require_staff
from app.schemas.appointment import AppointmentCreate, AppointmentResponse
from app.schemas.auth import CurrentUser
from app.services.appointment import AppointmentService

router = APIRouter(prefix="/appointments", tags=["appointments"])

@router.get("", response_model=list[AppointmentResponse])
def read_appointments(
    data_inicio: date,
    data_fim: date,
    medico_id: Optional[int] = None,
    usuario: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
) -> list[AppointmentResponse]:
    return AppointmentService(db).listar_agenda(usuario, data_inicio, data_fim, medico_id)

@router.post("", response_model=AppointmentResponse, status_code=status.HTTP_201_CREATED)
def create_appointment(
    dados: AppointmentCreate,
    usuario: CurrentUser = Depends(require_recepcionista),
    db: Session = Depends(get_db),
) -> AppointmentResponse:
    return AppointmentService(db).agendar_pela_recepcao(dados, usuario)
