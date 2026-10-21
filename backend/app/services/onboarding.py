from datetime import timedelta
from sqlalchemy.orm import Session
from app.exceptions import AuthenticationError, NotFoundError
from app.models.auth_token import AuthToken
from app.models.enums import EscopoJwt, TipoToken
from app.models.user import User
from app.repositories.patient import PatientRepository
from app.repositories.user import UserRepository
from app.schemas.auth import CurrentUser, SessaoDeOnboarding, TokenResponse
from app.schemas.onboarding import (
    CadastroDoPacienteResponse,
    CompletarCadastroRequest,
    EspiadaDoLinkResponse,
    OnboardingTokenResponse,
)
from app.services.auth_token import MENSAGEM_LINK_INVALIDO, AuthTokenService
from app.services.policies import MENSAGEM_PACIENTE_NAO_ENCONTRADO
from app.utils.datetime import agora
from app.utils.mascara import mascarar_email
from app.utils.security import criar_access_token, hash_senha

DURACAO_DA_SESSAO_DE_ONBOARDING = timedelta(minutes=30)

class OnboardingService:
    def __init__(self, db: Session):
        self.users = UserRepository(db)
        self.patients = PatientRepository(db)
        self.tokens = AuthTokenService(db)

    def espiar_link(self, token: str) -> EspiadaDoLinkResponse:
        auth_token, conta = self._link_e_conta(token)
        return EspiadaDoLinkResponse(
            nome=conta.name, email_mascarado=mascarar_email(conta.email), expira_em=auth_token.expira_em
        )

    # espia, não consome: o paciente pode recarregar a página no meio do cadastro e abrir a sessão de novo
    def abrir_sessao(self, token: str) -> OnboardingTokenResponse:
        auth_token, conta = self._link_e_conta(token)
        return OnboardingTokenResponse(
            access_token=criar_access_token(
                conta.id,
                conta.token_version,
                escopo=EscopoJwt.ONBOARDING,
                duracao=DURACAO_DA_SESSAO_DE_ONBOARDING,
                link=auth_token.id,
            )
        )

    def completar_cadastro(
        self, sessao: SessaoDeOnboarding, dados: CompletarCadastroRequest
    ) -> CadastroDoPacienteResponse:
        patient = self.patients.get_by_user_id(sessao.user_id)
        if patient is None:
            raise NotFoundError(MENSAGEM_PACIENTE_NAO_ENCONTRADO)
        # parcial: o que a recepção já gravou e o paciente não mandou continua como estava
        atualizado = self.patients.update(patient, dados.model_dump(exclude_unset=True))
        return CadastroDoPacienteResponse.model_validate(atualizado)

    def definir_senha(self, sessao: SessaoDeOnboarding, nova_senha: str) -> TokenResponse:
        # o bcrypt é lento de propósito: roda antes de travar a conta e o link
        password_hash = hash_senha(nova_senha)
        versao_gravada: list[int] = []

        def gravar_senha(user_id: int) -> None:
            versao_gravada.append(self.users.gravar_senha(user_id, password_hash, agora()))

        self.tokens.consumir_link(sessao.link_id, sessao.user_id, TipoToken.PRIMEIRO_ACESSO, gravar_senha)
        conta = self.users.get_by_id(sessao.user_id)
        return TokenResponse(
            access_token=criar_access_token(conta.id, versao_gravada[0]), usuario=CurrentUser.model_validate(conta)
        )

    def _link_e_conta(self, token: str) -> tuple[AuthToken, User]:
        auth_token = self.tokens.espiar(token, TipoToken.PRIMEIRO_ACESSO)
        conta = self.users.get_by_id(auth_token.user_id)
        if conta is None or not conta.is_active:
            raise AuthenticationError(MENSAGEM_LINK_INVALIDO)
        return auth_token, conta
