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

class ConsultationCreate(ConsultationBase):
    pass

class ConsultationUpdate(BaseModel):
    audio_path: Optional[str] = None
    transcricao: Optional[str] = None
    laudo: Optional[str] = None
    status: Optional[StatusConsulta] = None
    prescription_ids: Optional[List[int]] = None


class ConsultationResponse(ConsultationBase):
    id: int
    data: datetime

    class Config:
        from_attributes = True
