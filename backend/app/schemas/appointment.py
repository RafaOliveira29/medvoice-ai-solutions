from dataclasses import dataclass
from datetime import date, datetime
from typing import Optional
from pydantic import AwareDatetime, BaseModel, ConfigDict
from app.models.enums import OrigemAgendamento, StatusAgendamento

class AppointmentResponse(BaseModel):
    id: int
    inicio: datetime
    fim: datetime
    status: StatusAgendamento
    origem: OrigemAgendamento
    medico_id: int
    medico_nome: str
    medico_especialidade: Optional[str]
    medico_especialidade_nome: Optional[str]
    paciente_id: int
    paciente_nome: Optional[str]
    consultation_id: Optional[int]

# o fim, a origem e quem criou não vêm do corpo: saem da duração do médico, da rota e da sessão
class AppointmentCreate(BaseModel):
    medico_id: int
    paciente_id: int
    inicio: AwareDatetime

class MeAppointmentCreate(BaseModel):
    medico_id: int
    inicio: AwareDatetime

class AppointmentStatusUpdate(BaseModel):
    status: StatusAgendamento

class ResumoDaAgendaResponse(BaseModel):
    agendado: int
    confirmado: int
    realizado: int
    faltou: int
    cancelado: int

# trocar o médico ou o paciente é cancelar e agendar de novo: o campo a mais é recusado, não ignorado em silêncio
class AppointmentReschedule(BaseModel):
    model_config = ConfigDict(extra="forbid")

    inicio: AwareDatetime

@dataclass(frozen=True)
class FiltroDaAgenda:
    data_inicio: Optional[date] = None
    data_fim: Optional[date] = None
    medico_id: Optional[int] = None
    paciente_id: Optional[int] = None
    status: tuple[StatusAgendamento, ...] = ()
    limit: Optional[int] = None
    offset: Optional[int] = None
