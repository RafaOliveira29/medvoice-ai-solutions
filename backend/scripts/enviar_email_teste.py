import sys
from pathlib import Path

# roda por caminho (python backend/scripts/enviar_email_teste.py), fora do pacote: o app precisa estar no sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import settings
from app.services.email import get_email_service
from app.services.email.smtp_service import mascarar_email
from app.utils.datetime import agora, fuso_local

ASSUNTO = "MedVoice AI Solutions: e-mail de teste"
USO = "Uso: python backend/scripts/enviar_email_teste.py destinatario@exemplo.com"

def corpo_do_teste() -> str:
    enviado_em = agora().astimezone(fuso_local())
    return (
        "Este é um e-mail de teste do MedVoice AI Solutions.\n\n"
        f"Enviado em {enviado_em:%d/%m/%Y às %H:%M} pelo provider {settings.EMAIL_PROVIDER}.\n"
        f"Endereço do sistema: {settings.FRONTEND_URL}\n"
    )

def enviar_email_de_teste(destinatario: str) -> bool:
    if settings.EMAIL_PROVIDER == "smtp":
        # o erro do envio sai no stderr: sem o flush, ele apareceria antes desta linha com a saída redirecionada
        print(f"Enviando por SMTP ({settings.SMTP_HOST}:{settings.SMTP_PORT}) para {mascarar_email(destinatario)}...", flush=True)
    entregue = get_email_service().enviar(destinatario, ASSUNTO, corpo_do_teste())
    if settings.EMAIL_PROVIDER == "console":
        print("Provider console: o e-mail acima não saiu do terminal. Para o envio real, EMAIL_PROVIDER=smtp no .env.")
    elif entregue:
        print("Entregue ao servidor SMTP. Confira a caixa de entrada (e o spam) do destinatário.")
    else:
        print("Falhou: o tipo do erro está na linha acima. Causas comuns no backend/README.md.")
    return entregue

def main(argumentos: list[str]) -> int:
    if len(argumentos) != 1:
        print(USO)
        return 2
    return 0 if enviar_email_de_teste(argumentos[0]) else 1

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
