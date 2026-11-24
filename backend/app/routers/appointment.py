from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_recepcionista, require_staff
from app.dependencies.paginacao import LIMITE_MAXIMO
from app.models.enums import StatusAgendamento
from app.routers.consultation import OFFSET_MAXIMO_DA_BUSCA
from app.schemas.appointment import (
    AppointmentCreate,
    AppointmentReschedule,
    AppointmentResponse,
    AppointmentStatusUpdate,
    FiltroDaAgenda,
    ResumoDaAgendaResponse,
)
from app.schemas.auth import CurrentUser
from app.services.appointment import AppointmentService

router = APIRouter(prefix="/appointments", tags=["appointments"])

@router.get("", response_model=list[AppointmentResponse])
def read_appointments(
    data_inicio: Optional[date] = None,
    data_fim: Optional[date] = None,
    medico_id: Optional[int] = None,
    paciente_id: Optional[int] = None,
    situacoes: list[StatusAgendamento] = Query([], alias="status"),
    limit: Optional[int] = Query(None, ge=1, le=LIMITE_MAXIMO),
    offset: Optional[int] = Query(None, ge=0, le=OFFSET_MAXIMO_DA_BUSCA),
    usuario: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
) -> list[AppointmentResponse]:
    filtro = FiltroDaAgenda(
        data_inicio=data_inicio,
        data_fim=data_fim,
        medico_id=medico_id,
        paciente_id=paciente_id,
        status=tuple(situacoes),
        limit=limit,
        offset=offset,
    )
    return AppointmentService(db).listar_agenda(usuario, filtro)

# antes de qualquer rota com /{appointment_id}: declarada depois, "resumo" seria lido como id e daria 422
@router.get("/resumo", response_model=ResumoDaAgendaResponse)
def read_resumo_do_paciente(
    paciente_id: int,
    usuario: CurrentUser = Depends(require_staff),
    db: Session = Depends(get_db),
) -> ResumoDaAgendaResponse:
    return AppointmentService(db).resumo_do_paciente(usuario, paciente_id)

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
