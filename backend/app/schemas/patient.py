from pydantic import BaseModel, BeforeValidator, Field
from datetime import datetime
from typing import Annotated, Optional, List
from app.schemas.consultation import ConsultationResponse

def _blank_to_none(value: object) -> object:
    if isinstance(value, str) and not value.strip():
        return None
    return value

OptionalText = Annotated[Optional[str], BeforeValidator(_blank_to_none)]

class PatientBase(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    age: Optional[int] = Field(None, ge=0, le=150)
    gender: OptionalText = Field(None, min_length=1, max_length=30)
    email: OptionalText = Field(None, pattern=r"^\S+@\S+\.\S+$", max_length=100)
    phone: OptionalText = Field(None, max_length=20)
    observations: OptionalText = Field(None, max_length=1000)

class PatientCreate(PatientBase):
    pass

class PatientUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=100)
    age: Optional[int] = Field(None, ge=0, le=150)
    gender: OptionalText = Field(None, min_length=1, max_length=30)
    email: OptionalText = Field(None, pattern=r"^\S+@\S+\.\S+$", max_length=100)
    phone: OptionalText = Field(None, max_length=20)
    observations: OptionalText = Field(None, max_length=1000)

class PatientResponse(PatientBase):
    id: int
    created_at: datetime

    class Config:
        from_attributes = True

class PatientListResponse(PatientResponse):
    consultation_count: int = 0
    last_consultation_date: Optional[datetime] = None

class PatientProfileResponse(PatientResponse):
    consultas: List[ConsultationResponse] = []
