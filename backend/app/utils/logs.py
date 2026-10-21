import logging
import re

# rotas que recebem o link descartável na própria URL: o access log gravaria o token em claro
SEGMENTO_COM_TOKEN = re.compile(r"(/auth/(?:primeiro-acesso|redefinir-senha)/)[^/?#\s]+")

def mascarar_token_da_url(texto: str) -> str:
    return SEGMENTO_COM_TOKEN.sub(r"\1***", texto)

class MascararTokenDaUrl(logging.Filter):
    # o uvicorn manda o caminho nos args do registro, e não na mensagem já formatada
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(mascarar_token_da_url(arg) if isinstance(arg, str) else arg for arg in record.args)
        elif isinstance(record.msg, str):
            record.msg = mascarar_token_da_url(record.msg)
        return True

def instalar_mascara_no_access_log() -> None:
    access_log = logging.getLogger("uvicorn.access")
    if not any(isinstance(filtro, MascararTokenDaUrl) for filtro in access_log.filters):
        access_log.addFilter(MascararTokenDaUrl())

# o uvicorn configura só os loggers dele: sem handler próprio, o INFO da aplicação morreria no root, que fica em WARNING
def configurar_log_da_aplicacao() -> None:
    logger = logging.getLogger("app")
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(levelname)s:     %(name)s - %(message)s"))
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
