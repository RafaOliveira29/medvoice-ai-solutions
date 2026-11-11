from datetime import datetime
from typing import Annotated, Optional
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from app.models.exam_result import ExamResult

TITULO_MAXIMO = 200
NOME_ORIGINAL_MAXIMO = 200

TituloDoResultado = Annotated[str, StringConstraints(strip_whitespace=True, max_length=TITULO_MAXIMO)]

# o texto extraído do PDF nunca sai: ele só serve à busca
class ResultadoDaEquipe(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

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

# o enviado_por_mim depende de quem pergunta: sem a sessão não há como montar a resposta
class ExamResultResponse(ResultadoDaEquipe):
    enviado_por_mim: bool

    @classmethod
    def da_sessao(cls, resultado: ExamResult, usuario_id: int) -> "ExamResultResponse":
        dados = ResultadoDaEquipe.model_validate(resultado)
        return cls(**dict(dados), enviado_por_mim=resultado.enviado_por_user_id == usuario_id)

class BuscaResultadoDeExameResponse(BaseModel):
    exam_result_id: int
    paciente_id: int
    paciente_nome: str
    data: datetime
    titulo: Optional[str]
    exame_descricao: Optional[str]
    enviado_pelo_paciente: bool
    trecho: str

class BuscaResultadosDeExameResponse(BaseModel):
    total: int
    resultados: list[BuscaResultadoDeExameResponse]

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
