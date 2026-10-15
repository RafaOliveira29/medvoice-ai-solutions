from app.services.email.base import BaseEmailService

class ConsoleEmailService(BaseEmailService):
    def enviar(self, destinatario: str, assunto: str, corpo: str) -> bool:
        linhas = ["===== E-mail (provider console) =====", f"Para: {destinatario}", f"Assunto: {assunto}", "", corpo, "=" * 37]
        print("\n".join(linhas))
        return True
