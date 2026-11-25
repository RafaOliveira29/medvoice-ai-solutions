from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict
from app.schemas.exam_request import ExamRequestItemResponse
from app.schemas.onboarding import CompletarCadastroRequest

class MePatientResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: Optional[str]
    email: Optional[str]
    age: Optional[int]
    gender: Optional[str]
    phone: Optional[str]
    observations: Optional[str]

# o nome e o e-mail ficam de fora: o e-mail é o login, e o nome é o do prontuário
class MePatientUpdate(CompletarCadastroRequest):
    pass

# sem transcrição, áudio nem status: o paciente lê só o laudo que o médico liberou
class MeConsultationResponse(BaseModel):
    id: int
    data: Optional[datetime]
    liberado_em: datetime
    titulo: Optional[str]
    laudo: Optional[str]
    medico_nome: str

# sem paciente_id nem consultation_id: o pedido é do prontuário da sessão, e a consulta pode não estar liberada
class MeExamRequestResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    medico_nome: str
    medico_crm: Optional[str]
    data: datetime
    indicacao_clinica: Optional[str]
    exames: list[ExamRequestItemResponse]
