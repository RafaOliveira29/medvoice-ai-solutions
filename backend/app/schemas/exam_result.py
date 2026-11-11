from datetime import datetime
from typing import Annotated, Optional
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

TITULO_MAXIMO = 200
NOME_ORIGINAL_MAXIMO = 200

TituloDoResultado = Annotated[str, StringConstraints(strip_whitespace=True, max_length=TITULO_MAXIMO)]

# o texto extraído do PDF nunca sai: ele só serve à busca
class ExamResultResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    paciente_id: int
    exam_request_item_id: Optional[int]
    exame_descricao: Optional[str]
    titulo: Optional[str]
    nome_original: str
    tamanho_bytes: int
    enviado_pelo_paciente: bool
    enviado_por_nome: str
    data: datetime = Field(validation_alias="created_at")
    tem_texto: bool

# o prontuário é o da sessão, e o nome de quem enviou é da equipe ou do próprio paciente: nenhum dos dois serve ao portal
class MeExamResultResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    exam_request_item_id: Optional[int]
    exame_descricao: Optional[str]
    titulo: Optional[str]
    nome_original: str
    tamanho_bytes: int
    enviado_pelo_paciente: bool
    data: datetime = Field(validation_alias="created_at")
    tem_texto: bool
