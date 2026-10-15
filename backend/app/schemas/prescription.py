from pydantic import BaseModel, Field
from datetime import datetime
from typing import Optional, List
from app.schemas.consultation import ConsultationResponse

class PrescriptionBase(BaseModel):
    paciente_id: int
    titulo: str = Field(..., min_length=2, max_length=120)
    conteudo: str = Field(..., min_length=1)

class PrescriptionCreate(PrescriptionBase):
    consultation_ids: Optional[List[int]] = None

class PrescriptionUpdate(BaseModel):
    titulo: Optional[str] = Field(None, min_length=2, max_length=120)
    conteudo: Optional[str] = Field(None, min_length=1)
    consultation_ids: Optional[List[int]] = None

class PrescriptionResponse(PrescriptionBase):
    id: int
    medico_id: int
    data: datetime

    class Config:
        from_attributes = True

class PrescriptionDetailResponse(PrescriptionResponse):
    consultas: List[ConsultationResponse] = []
