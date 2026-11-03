from datetime import datetime
from pydantic import BaseModel
from app.models.enums import Especialidade

# lista fechada: o paciente vê este DTO, e um campo novo da conta do médico só chega a ele se for escrito aqui
class DoctorPublicResponse(BaseModel):
    id: int
    name: str
    specialty: Especialidade

class FreeSlotResponse(BaseModel):
    inicio: datetime
    fim: datetime
