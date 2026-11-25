from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from datetime import datetime
from typing import Annotated, Optional, List
from app.schemas.consultation import ConsultationResponse

ITENS_MAXIMOS = 30
MENSAGEM_RECEITA_VAZIA = "A receita precisa de ao menos um medicamento ou de observações."

Medicamento = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Posologia = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]

def tem_observacoes(conteudo: Optional[str]) -> bool:
    return bool(conteudo and conteudo.strip())

class PrescriptionItemIn(BaseModel):
    medicamento: Medicamento
    posologia: Posologia

class PrescriptionItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    medicamento: str
    posologia: str

class PrescriptionBase(BaseModel):
    paciente_id: int
    titulo: str = Field(..., min_length=2, max_length=120)
    conteudo: Optional[str] = Field(None, min_length=1)

class PrescriptionCreate(PrescriptionBase):
    itens: List[PrescriptionItemIn] = Field(default_factory=list, max_length=ITENS_MAXIMOS)
    consultation_ids: Optional[List[int]] = None

    @model_validator(mode="after")
    def exigir_conteudo(self) -> "PrescriptionCreate":
        if not self.itens and not tem_observacoes(self.conteudo):
            raise ValueError(MENSAGEM_RECEITA_VAZIA)
        return self

class PrescriptionUpdate(BaseModel):
    titulo: Optional[str] = Field(None, min_length=2, max_length=120)
    conteudo: Optional[str] = Field(None, min_length=1)
    itens: Optional[List[PrescriptionItemIn]] = Field(None, max_length=ITENS_MAXIMOS)
    consultation_ids: Optional[List[int]] = None

class PrescriptionResponse(PrescriptionBase):
    id: int
    medico_id: int
    medico_nome: str
    medico_crm: Optional[str]
    data: datetime
    itens: List[PrescriptionItemResponse] = []

    class Config:
        from_attributes = True

class PrescriptionDetailResponse(PrescriptionResponse):
    consultas: List[ConsultationResponse] = []
