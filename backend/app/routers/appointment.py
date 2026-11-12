from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_recepcionista, require_staff
from app.schemas.appointment import (
    AppointmentCreate,
    AppointmentReschedule,
    AppointmentResponse,
    AppointmentStatusUpdate,
)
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

# não há DELETE: cancelar e marcar falta são mudanças de status, e o agendamento fica como registro
@router.patch("/{appointment_id}/status", response_model=AppointmentResponse)
def update_appointment_status(
    appointment_id: int,
    dados: AppointmentStatusUpdate,
    usuario: CurrentUser = Depends(require_recepcionista),
    db: Session = Depends(get_db),
) -> AppointmentResponse:
    return AppointmentService(db).mudar_status(appointment_id, dados.status, usuario)

@router.get("/{appointment_id}", response_model=AppointmentResponse)
def read_appointment(
    appointment_id: int,
    usuario: CurrentUser = Depends(require_recepcionista),
    db: Session = Depends(get_db),
) -> AppointmentResponse:
    return AppointmentService(db).buscar(appointment_id, usuario)

@router.patch("/{appointment_id}/horario", response_model=AppointmentResponse)
def reschedule_appointment(
    appointment_id: int,
    dados: AppointmentReschedule,
    usuario: CurrentUser = Depends(require_recepcionista),
    db: Session = Depends(get_db),
) -> AppointmentResponse:
    return AppointmentService(db).reagendar(appointment_id, dados, usuario)
