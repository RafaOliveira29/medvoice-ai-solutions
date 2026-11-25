from google.api_core.retry import Retry, if_exception_type
from google.api_core import exceptions as erros_do_google
from app.config import settings

# cópia fiel do prompt anterior à saída estruturada (commit 4f5e8a3), texto separado por "###", só para a comparação
MODELO = "gemini-2.5-flash"

def gerar_laudo_antigo(transcription: str, name: str) -> str:
    import google.generativeai as genai

    genai.configure(api_key=settings.GEMINI_API_KEY)
    model = genai.GenerativeModel(MODELO)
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
        "timeout": 60,
        "retry": Retry(predicate=if_exception_type(erros_do_google.ServiceUnavailable), timeout=120),
    }
    return model.generate_content(prompt, request_options=opcoes).text
