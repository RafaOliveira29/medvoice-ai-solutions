from typing import Any, Optional
import google.generativeai as genai
from google.api_core import exceptions as erros_do_google
from google.api_core.retry import Retry, if_exception_type
from pydantic import ValidationError
from app.config import settings
from app.exceptions import FalhaNaIA
from app.models.enums import CausaErroProcessamento
from app.services.report.base import BaseReportService, LaudoComVerificacao
from app.services.report.laudo_gerado import ESQUEMA_DO_LAUDO, LaudoGerado, montar_texto
from app.services.report.prompt import INSTRUCOES_CLINICAS, TEMPERATURA, conteudo_da_consulta
from app.services.report.verificacao import verificar

MODELO = "gemini-2.5-flash"

# sem limite, a biblioteca espera até 600 s por tentativa, e a consulta ficaria esse tempo todo em "processando"
TEMPO_POR_TENTATIVA_SEGUNDOS = 60
TEMPO_TOTAL_SEGUNDOS = 120

CONFIGURACAO_DA_GERACAO: dict[str, Any] = {
    "temperature": TEMPERATURA,
    "response_mime_type": "application/json",
    "response_schema": ESQUEMA_DO_LAUDO,
}

def _nome_do_paciente(patient_info: Optional[dict]) -> str:
    return patient_info.get("name", "Paciente") if patient_info else "Paciente"

class LLMReportService(BaseReportService):
    def __init__(self) -> None:
        genai.configure(api_key=settings.GEMINI_API_KEY)
        self.model = genai.GenerativeModel(MODELO, system_instruction=INSTRUCOES_CLINICAS)

    def generate_report(self, transcription: str, patient_info: Optional[dict] = None) -> LaudoComVerificacao:
        laudo = self.gerar_estruturado(transcription, patient_info)
        verificacao = verificar(laudo, transcription, _nome_do_paciente(patient_info))
        return LaudoComVerificacao(texto=montar_texto(laudo), verificacao=verificacao)

    def gerar_estruturado(self, transcription: str, patient_info: Optional[dict] = None) -> LaudoGerado:
        opcoes = {
            "timeout": TEMPO_POR_TENTATIVA_SEGUNDOS,
            "retry": Retry(
                predicate=if_exception_type(erros_do_google.ServiceUnavailable), timeout=TEMPO_TOTAL_SEGUNDOS
            ),
        }
        try:
            response = self.model.generate_content(
                conteudo_da_consulta(transcription, _nome_do_paciente(patient_info)),
                generation_config=CONFIGURACAO_DA_GERACAO,
                request_options=opcoes,
            )
        except (erros_do_google.DeadlineExceeded, erros_do_google.RetryError) as erro:
            raise FalhaNaIA(CausaErroProcessamento.LAUDO_TEMPO_ESGOTADO) from erro
        except erros_do_google.ResourceExhausted as erro:
            raise FalhaNaIA(CausaErroProcessamento.LAUDO_COTA) from erro

        try:
            # o .text levanta ValueError quando a resposta vem bloqueada ou sem candidato
            return LaudoGerado.model_validate_json(response.text)
        except (ValueError, ValidationError) as erro:
            raise FalhaNaIA(CausaErroProcessamento.LAUDO) from erro
