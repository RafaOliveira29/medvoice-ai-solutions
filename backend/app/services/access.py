from datetime import datetime
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.config import settings
from app.exceptions import BusinessRuleError, InvalidDataError, NotFoundError
from app.models.enums import Papel, StatusEnvio, TipoToken
from app.models.patient import Patient
from app.models.user import User
from app.repositories.patient import PatientRepository
from app.repositories.user import UserRepository
from app.schemas.access import AccessLinkResponse
from app.schemas.auth import CurrentUser
from app.services.auth_token import AuthTokenService
from app.services.email import get_email_service
from app.services.email.base import BaseEmailService
from app.services.policies import MENSAGEM_PACIENTE_NAO_ENCONTRADO, assert_pode_liberar_acesso
from app.utils.datetime import fuso_local
from app.utils.mascara import mascarar_email

MENSAGEM_PACIENTE_SEM_EMAIL = "O paciente precisa de e-mail cadastrado para receber o link"
MENSAGEM_EMAIL_DE_OUTRA_CONTA = "Este e-mail já pertence a outra conta do sistema. Confira o e-mail cadastrado do paciente."
MENSAGEM_SENHA_JA_CRIADA = "Este paciente já criou a senha e entra pela tela de login com o e-mail e a senha dele."
MENSAGEM_CONTA_INATIVADA = "A conta deste paciente foi inativada pelo administrador e não recebe link de acesso."
ASSUNTO_DO_LINK = "MedVoice: seu acesso ao portal do paciente"

# o modo console só imprime no terminal do servidor: responder "enviado" afirmaria um e-mail que não saiu da máquina
def resultado_do_envio(servico_de_email: BaseEmailService, entregue: bool) -> StatusEnvio:
    if not servico_de_email.ENTREGA_DE_VERDADE:
        return StatusEnvio.CONSOLE
    return StatusEnvio.ENVIADO if entregue else StatusEnvio.FALHOU

class AccessService:
    def __init__(self, db: Session):
        self.patients = PatientRepository(db)
        self.users = UserRepository(db)
        self.tokens = AuthTokenService(db)

    def liberar_acesso(self, patient_id: int, usuario: CurrentUser) -> AccessLinkResponse:
        assert_pode_liberar_acesso(usuario)
        # a trava na ficha serializa dois pedidos do mesmo paciente: o segundo já encontra a conta vinculada
        patient = self.patients.get_by_id_para_atualizar(patient_id)
        if patient is None:
            raise NotFoundError(MENSAGEM_PACIENTE_NAO_ENCONTRADO)
        if not patient.email:
            raise InvalidDataError(MENSAGEM_PACIENTE_SEM_EMAIL)
        email, nome = patient.email, patient.name or patient.email
        try:
            conta = self._conta_do_paciente(patient, email, nome)
            # a conta nova e o vínculo entram no commit único do gerar: nenhuma falha deixa conta sem link
            token = self.tokens.gerar(conta.id, TipoToken.PRIMEIRO_ACESSO, criado_por=usuario.id)
        except IntegrityError:
            raise BusinessRuleError(MENSAGEM_EMAIL_DE_OUTRA_CONTA) from None
        expira_em = self.tokens.espiar(token, TipoToken.PRIMEIRO_ACESSO).expira_em
        link = link_de_primeiro_acesso(token)
        # o envio vem depois do commit: o e-mail nunca leva o link de um token desfeito
        servico_de_email = get_email_service()
        entregue = servico_de_email.enviar(email, ASSUNTO_DO_LINK, corpo_do_primeiro_acesso(nome, link, expira_em))
        return AccessLinkResponse(
            email_mascarado=mascarar_email(email),
            expira_em=expira_em,
            link=link if settings.EXPOR_LINK_ACESSO else None,
            envio=resultado_do_envio(servico_de_email, entregue),
        )

    def _conta_do_paciente(self, patient: Patient, email: str, nome: str) -> User:
        if patient.user_id is None:
            # sem esta checagem, um e-mail digitado errado ligaria o prontuário à conta de outra pessoa
            self._exigir_email_livre(email)
            conta = self.users.adicionar(User(name=nome, email=email, role=Papel.PACIENTE))
            self.patients.vincular_conta(patient, conta.id)
            return conta
        conta = self.users.get_by_id(patient.user_id)
        # antes da senha: um link para a conta inativada não abriria nada, e "já criou a senha" esconderia o motivo
        if not conta.is_active:
            raise BusinessRuleError(MENSAGEM_CONTA_INATIVADA)
        if conta.password_hash is not None:
            raise BusinessRuleError(MENSAGEM_SENHA_JA_CRIADA)
        # a recepcionista corrigiu o e-mail da ficha: o login da conta acompanha, senão o paciente não entraria
        if conta.email.lower() != email.lower():
            self._exigir_email_livre(email)
            self.users.trocar_email(conta, email)
        return conta

    def _exigir_email_livre(self, email: str) -> None:
        if self.users.get_by_email(email) is not None:
            raise BusinessRuleError(MENSAGEM_EMAIL_DE_OUTRA_CONTA)

def link_de_primeiro_acesso(token: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/acesso/{token}"

def corpo_do_primeiro_acesso(nome: str, link: str, expira_em: datetime) -> str:
    validade = expira_em.astimezone(fuso_local())
    return (
        f"Olá, {nome}.\n\n"
        "A clínica liberou o seu acesso ao portal do paciente MedVoice. "
        "Para criar a sua senha, abra o link abaixo:\n\n"
        f"{link}\n\n"
        f"O link vale até {validade:%d/%m/%Y às %H:%M} e funciona uma vez só. "
        "Se você não esperava este e-mail, pode ignorá-lo.\n"
    )
