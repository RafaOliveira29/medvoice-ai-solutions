from datetime import datetime
from typing import Annotated, Optional
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

EXAMES_MAXIMOS = 20
INDICACAO_MAXIMA = 1000

DescricaoDoExame = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
IndicacaoClinica = Annotated[str, StringConstraints(strip_whitespace=True, max_length=INDICACAO_MAXIMA)]

def _indicacao_ou_nada(valor: Optional[str]) -> Optional[str]:
    return valor or None

class ExamRequestItemIn(BaseModel):
    descricao: DescricaoDoExame

class ExamRequestItemUpdate(BaseModel):
    id: Optional[int] = None
    descricao: DescricaoDoExame

class ExamRequestItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    descricao: str

class ExamRequestCreate(BaseModel):
    paciente_id: int
    consultation_id: Optional[int] = None
    indicacao_clinica: Optional[IndicacaoClinica] = None
    exames: list[ExamRequestItemIn] = Field(..., min_length=1, max_length=EXAMES_MAXIMOS)

    _indicacao = field_validator("indicacao_clinica")(_indicacao_ou_nada)

class ExamRequestUpdate(BaseModel):
    consultation_id: Optional[int] = None
    indicacao_clinica: Optional[IndicacaoClinica] = None
    exames: Optional[list[ExamRequestItemUpdate]] = Field(None, min_length=1, max_length=EXAMES_MAXIMOS)

    _indicacao = field_validator("indicacao_clinica")(_indicacao_ou_nada)

class ExamRequestResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    paciente_id: int
    medico_id: int
    medico_nome: str
    medico_crm: Optional[str]
    consultation_id: Optional[int]
    data: datetime
    indicacao_clinica: Optional[str]
    exames: list[ExamRequestItemResponse]
