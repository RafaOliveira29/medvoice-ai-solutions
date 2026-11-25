from pydantic import AfterValidator, BaseModel, StringConstraints, model_validator
from pydantic_core import PydanticCustomError
from datetime import date, datetime
from typing import Annotated, Literal, Optional, List
from app.models.consultation import LAUDO_MAXIMO, TITULO_MAXIMO, TITULO_MINIMO, titulo_do_laudo
from app.models.enums import CausaErroProcessamento, OrigemConsulta, StatusConsulta
from app.utils.datetime import agora, fuso_local

def _laudo_ate_o_teto(laudo: str) -> str:
    if len(laudo) > LAUDO_MAXIMO:
        raise PydanticCustomError("laudo_longo", "O laudo passa do limite de 100.000 caracteres e não foi salvo.")
    return laudo

def _titulo_no_tamanho(titulo: str) -> str:
    if not TITULO_MINIMO <= len(titulo) <= TITULO_MAXIMO:
        raise PydanticCustomError(
            "titulo_tamanho", f"O título do laudo precisa ter de {TITULO_MINIMO} a {TITULO_MAXIMO} caracteres."
        )
    return titulo

def _ate_o_dia_local_de_hoje(dia: date) -> date:
    if dia > agora().astimezone(fuso_local()).date():
        raise PydanticCustomError("data_documento_futura", "A data do documento não pode ser futura.")
    return dia

def _vazio_vira_nulo(texto: str) -> Optional[str]:
    return texto or None

TextoDoDocumento = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
# o limite fica no str, dentro do Optional: aplicado ao Optional, um null enviado viraria TypeError em vez de valer
MedicoExterno = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120), AfterValidator(_vazio_vira_nulo)]
DataDoDocumento = Annotated[date, AfterValidator(_ate_o_dia_local_de_hoje)]
TituloDoLaudo = Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(_titulo_no_tamanho)]

SecaoDoLaudo = Literal["identificacao", "queixa_principal", "historia", "conduta"]

class VerificacaoLaudo(BaseModel):
    apoiado: bool
    secoes_sem_apoio: List[SecaoDoLaudo]
    numeros_sem_apoio: List[str]

class ConsultationBase(BaseModel):
    paciente_id: int
    audio_path: Optional[str] = None
    transcricao: Optional[str] = None
    laudo: Optional[str] = None
    status: StatusConsulta = StatusConsulta.PENDENTE

class ConsultationCreate(BaseModel):
    paciente_id: int
    appointment_id: Optional[int] = None

class ConsultationImport(BaseModel):
    titulo: TextoDoDocumento
    clinica_origem: TextoDoDocumento
    medico_externo: Optional[MedicoExterno] = None
    data_documento: DataDoDocumento

class ConsultationUpdate(BaseModel):
    titulo: Optional[TituloDoLaudo] = None
    laudo: Optional[Annotated[str, AfterValidator(_laudo_ate_o_teto)]] = None
    prescription_ids: Optional[List[int]] = None

# sem o teto do PUT, de propósito: recusar aqui faria o pipeline perder o laudo já gerado
class ConsultationInternalUpdate(BaseModel):
    status: Optional[StatusConsulta] = None
    audio_path: Optional[str] = None
    transcricao: Optional[str] = None
    laudo: Optional[str] = None
    erro_detalhe: Optional[CausaErroProcessamento] = None
    verificacao_laudo: Optional[VerificacaoLaudo] = None


class ConsultationResponse(ConsultationBase):
    id: int
    medico_id: int
    data: datetime
    liberado_em: Optional[datetime] = None
    erro_detalhe: Optional[CausaErroProcessamento] = None
    verificacao_laudo: Optional[VerificacaoLaudo] = None
    origem: OrigemConsulta
    laudo_a_mao: bool = False
    titulo: Optional[str] = None
    clinica_origem: Optional[str] = None
    medico_externo: Optional[str] = None
    data_documento: Optional[date] = None
    tem_arquivo: bool = False
    nome_original: Optional[str] = None

    class Config:
        from_attributes = True

    @model_validator(mode="after")
    def _titulo_padrao(self) -> "ConsultationResponse":
        self.titulo = titulo_do_laudo(self.titulo, self.origem, self.laudo_a_mao, self.laudo is not None)
        return self

# o NUL recusado aqui chegaria ao driver do banco como erro 500
TermoDaBusca = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200, pattern=r"^[^\x00]*$")
]

class BuscaResultadoResponse(BaseModel):
    consultation_id: int
    paciente_id: int
    paciente_nome: str
    data: datetime
    origem: OrigemConsulta
    laudo_a_mao: bool
    titulo: Optional[str] = None
    clinica_origem: Optional[str] = None
    trecho: str

    @model_validator(mode="after")
    def _titulo_padrao(self) -> "BuscaResultadoResponse":
        # sem título gravado, a consulta da IA só casa com a busca pelo texto do laudo: ele existe
        self.titulo = titulo_do_laudo(self.titulo, self.origem, self.laudo_a_mao, True)
        return self

class BuscaLaudosResponse(BaseModel):
    total: int
    resultados: List[BuscaResultadoResponse]
