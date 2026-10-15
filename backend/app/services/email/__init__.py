from app.config import settings
from app.services.email.base import BaseEmailService
from app.services.email.console_service import ConsoleEmailService
from app.services.email.smtp_service import SmtpEmailService

def get_email_service() -> BaseEmailService:
    if settings.EMAIL_PROVIDER == "smtp":
        return SmtpEmailService()
    return ConsoleEmailService()
