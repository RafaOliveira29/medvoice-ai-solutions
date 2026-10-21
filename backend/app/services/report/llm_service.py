from typing import Optional
import google.generativeai as genai
from google.api_core import exceptions as erros_do_google
from google.api_core.retry import Retry, if_exception_type
from app.config import settings
from app.exceptions import FalhaNaIA
from app.models.enums import CausaErroProcessamento
from app.services.report.base import BaseReportService

# sem limite, a biblioteca espera até 600 s por tentativa, e a consulta ficaria esse tempo todo em "processando"
TEMPO_POR_TENTATIVA_SEGUNDOS = 60
TEMPO_TOTAL_SEGUNDOS = 120

class LLMReportService(BaseReportService):
    def __init__(self) -> None:
        genai.configure(api_key=settings.GEMINI_API_KEY)
        self.model = genai.GenerativeModel('gemini-2.5-flash')

    def generate_report(self, transcription: str, patient_info: Optional[dict] = None) -> str:
        name = patient_info.get("name", "Paciente") if patient_info else "Paciente"
        
        prompt = f"""
        Você é um assistente médico especialista de alta precisão. 
        Sua tarefa é ler a transcrição de uma consulta médica e estruturar um laudo clínico formal e profissional para o paciente '{name}'.
        
        Você DEVE extrair as informações relevantes da transcrição e organizá-las ESTRITAMENTE nas 4 seções abaixo.
        Utilize a formatação Markdown exata para os títulos (com 3 hashtags '### ' e a primeira letra maiúscula), pois o nosso sistema depende desta exata formatação para ler o seu retorno:

        ### Identificação
        (Inclua o nome do paciente, sexo, idade e outras informações de identificação, se mencionadas na consulta).

        ### Queixa principal
        (Resumo direto do motivo principal da consulta).

        ### História
        (Relato do paciente, evolução dos sintomas, comorbidades, alergias, etc., extraídos da consulta).

        ### Conduta
        (Orientações, medicamentos, exames pedidos ou recomendações dadas pelo médico na consulta).

        IMPORTANTE: 
        1. NÃO adicione nenhum título diferente destes.
        2. NÃO invente dados. Se uma informação (como idade ou medicamentos) não estiver clara na transcrição, deixe vago ou não mencione.
        3. Escreva de forma profissional, impessoal e médica.
        
        Transcrição do áudio da consulta:
        "{transcription}"
        """
        
        opcoes = {
            "timeout": TEMPO_POR_TENTATIVA_SEGUNDOS,
            "retry": Retry(
                predicate=if_exception_type(erros_do_google.ServiceUnavailable), timeout=TEMPO_TOTAL_SEGUNDOS
            ),
        }
        try:
            response = self.model.generate_content(prompt, request_options=opcoes)
        except (erros_do_google.DeadlineExceeded, erros_do_google.RetryError) as erro:
            raise FalhaNaIA(CausaErroProcessamento.LAUDO_TEMPO_ESGOTADO) from erro
        except erros_do_google.ResourceExhausted as erro:
            raise FalhaNaIA(CausaErroProcessamento.LAUDO_COTA) from erro

        return response.text

