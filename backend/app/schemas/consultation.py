from pydantic import BaseModel
from datetime import datetime
from typing import Optional, List
from app.models.enums import StatusConsulta

class ConsultationBase(BaseModel):
    paciente_id: int
    audio_path: Optional[str] = None
    transcricao: Optional[str] = None
    laudo: Optional[str] = None
    status: StatusConsulta = StatusConsulta.PENDENTE

class ConsultationCreate(BaseModel):
    paciente_id: int

class ConsultationUpdate(BaseModel):
    laudo: Optional[str] = None
    prescription_ids: Optional[List[int]] = None

class ConsultationInternalUpdate(BaseModel):
    status: Optional[StatusConsulta] = None
    audio_path: Optional[str] = None
    transcricao: Optional[str] = None
    laudo: Optional[str] = None


class ConsultationResponse(ConsultationBase):
    id: int
    medico_id: int
    data: datetime
    liberado_em: Optional[datetime] = None

    class Config:
        from_attributes = True
