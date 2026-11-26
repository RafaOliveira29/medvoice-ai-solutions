from datetime import time
from pydantic import BaseModel, ConfigDict
from app.schemas.admin import DuracaoDaConsulta

# dia, horas e sobreposição são conferidos no service: a tela recebe um 400 com a mensagem, e não o 422 do Pydantic
class JanelaDeAtendimento(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    dia_semana: int
    hora_inicio: time
    hora_fim: time

class HorariosDoMedico(BaseModel):
    duracao_consulta_min: DuracaoDaConsulta
    janelas: list[JanelaDeAtendimento]
