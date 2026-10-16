from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict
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
    laudo: Optional[str]
    medico_nome: str
