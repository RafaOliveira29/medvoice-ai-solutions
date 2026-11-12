from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional
from sqlalchemy.orm import Session
from app.config import settings
from app.models.enums import Papel, TipoToken
from app.repositories.user import UserRepository
from app.services.access import ASSUNTO_DO_LINK, corpo_do_primeiro_acesso, link_de_primeiro_acesso
from app.services.auth_token import AuthTokenService, LimiteDeLinksAtingido
from app.services.email import get_email_service
from app.utils.datetime import agora, fuso_local
from app.utils.security import hash_senha

# a mesma frase para e-mail cadastrado ou não: responder diferente faria da rota um "fulano é paciente daqui?"
RESPOSTA_DO_PEDIDO = "Se o e-mail estiver cadastrado, enviaremos um link para criar uma nova senha."
LIMITE_DE_LINKS_POR_HORA = 3
ASSUNTO_DA_REDEFINICAO = "MedVoice: redefinição de senha"

@dataclass(frozen=True)
class EmailPendente:
    destinatario: str
    assunto: str
    # o corpo leva o link: fora do repr, ele não vaza num log ou na exceção da tarefa em segundo plano
    corpo: str = field(repr=False)

def enviar_email(email: EmailPendente) -> None:
    get_email_service().enviar(email.destinatario, email.assunto, email.corpo)

def link_de_redefinicao(token: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/redefinir-senha/{token}"

def corpo_da_redefinicao(nome: str, link: str, expira_em: datetime) -> str:
    validade = expira_em.astimezone(fuso_local())
    return (
        f"Olá, {nome}.\n\n"
        "Recebemos um pedido para redefinir a sua senha do MedVoice. "
        "Para criar uma senha nova, abra o link abaixo:\n\n"
        f"{link}\n\n"
        f"O link vale até {validade:%d/%m/%Y às %H:%M} e funciona uma vez só. "
        "Se não foi você, ignore este e-mail: a sua senha continua a mesma.\n"
    )

class PasswordResetService:
    def __init__(self, db: Session):
        self.users = UserRepository(db)
        self.tokens = AuthTokenService(db)

    def pedir_redefinicao(self, email: str) -> Optional[EmailPendente]:
        conta = self.users.get_by_email(email)
        if conta is None or not conta.is_active:
            return None
        # o paciente que ainda não criou a senha recebe de novo o primeiro acesso, que completa o cadastro dele;
        # a conta de equipe sem senha (criada pelo administrador) cria a primeira senha pelo link de redefinição
        sem_onboarding = conta.password_hash is not None or conta.role is not Papel.PACIENTE
        tipo = TipoToken.RESET_SENHA if sem_onboarding else TipoToken.PRIMEIRO_ACESSO
        try:
            token = self.tokens.gerar(conta.id, tipo, criado_por=None, limite_por_hora=LIMITE_DE_LINKS_POR_HORA)
        except LimiteDeLinksAtingido:
            return None
        expira_em = self.tokens.espiar(token, tipo).expira_em
        if tipo is TipoToken.RESET_SENHA:
            corpo = corpo_da_redefinicao(conta.name, link_de_redefinicao(token), expira_em)
            return EmailPendente(conta.email, ASSUNTO_DA_REDEFINICAO, corpo)
        return EmailPendente(
            conta.email, ASSUNTO_DO_LINK, corpo_do_primeiro_acesso(conta.name, link_de_primeiro_acesso(token), expira_em)
        )

    def redefinir_senha(self, token: str, nova_senha: str) -> None:
        # o bcrypt é lento de propósito: roda antes de travar a conta e o link
        password_hash = hash_senha(nova_senha)

        def gravar_senha(user_id: int) -> None:
            self.users.gravar_senha(user_id, password_hash, agora())

        self.tokens.consumir(token, TipoToken.RESET_SENHA, gravar_senha)
