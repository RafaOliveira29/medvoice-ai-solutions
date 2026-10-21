import logging
import smtplib
import ssl
from email.message import EmailMessage
from app.config import settings
from app.services.email.base import BaseEmailService
from app.utils.mascara import mascarar_email

TIMEOUT_SMTP_SEGUNDOS = 10

logger = logging.getLogger(__name__)

class SmtpEmailService(BaseEmailService):
    ENTREGA_DE_VERDADE = True

    def enviar(self, destinatario: str, assunto: str, corpo: str) -> bool:
        try:
            # header com quebra de linha levanta ValueError aqui, antes de qualquer conexão
            mensagem = EmailMessage()
            mensagem["From"] = settings.EMAIL_FROM
            mensagem["To"] = destinatario
            mensagem["Subject"] = assunto
            mensagem.set_content(corpo)
            # sem timeout, um servidor pendurado prende para sempre a thread que roda o envio
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=TIMEOUT_SMTP_SEGUNDOS) as smtp:
                # sem contexto explícito, o starttls do smtplib aceita qualquer certificado
                smtp.starttls(context=ssl.create_default_context())
                smtp.login(settings.SMTP_USER, settings.SMTP_PASSWORD.get_secret_value())
                smtp.send_message(mensagem)
        except (OSError, ValueError) as erro:
            logger.error("Falha ao enviar e-mail para %s: %s", mascarar_email(destinatario), type(erro).__name__)
            return False
        return True
