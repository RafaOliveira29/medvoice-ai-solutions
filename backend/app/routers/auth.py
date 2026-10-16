from fastapi import APIRouter, BackgroundTasks, Depends, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import get_onboarding_session, logado_required
from app.dependencies.cache import sem_cache
from app.schemas.auth import (
    CurrentUser,
    EsqueciSenhaRequest,
    MensagemResponse,
    RedefinirSenhaRequest,
    SessaoDeOnboarding,
    TokenResponse,
    TrocaSenhaRequest,
)
from app.schemas.onboarding import (
    CadastroDoPacienteResponse,
    CompletarCadastroRequest,
    DefinirSenhaRequest,
    EspiadaDoLinkResponse,
    OnboardingTokenResponse,
    PatientAccessRequest,
)
from app.services.auth import AuthService
from app.services.onboarding import OnboardingService
from app.services.password_reset import RESPOSTA_DO_PEDIDO, PasswordResetService, enviar_email

router = APIRouter(prefix="/auth", tags=["auth"])

@router.post("/login", response_model=TokenResponse, dependencies=[Depends(sem_cache)])
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)) -> TokenResponse:
    return AuthService(db).login(form.username, form.password)

@router.get("/me", response_model=CurrentUser)
def me(usuario: CurrentUser = Depends(logado_required)) -> CurrentUser:
    return usuario

@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(usuario: CurrentUser = Depends(logado_required), db: Session = Depends(get_db)) -> None:
    AuthService(db).logout(usuario.id)

@router.post("/senha", response_model=TokenResponse, dependencies=[Depends(sem_cache)])
def trocar_senha(
    dados: TrocaSenhaRequest,
    usuario: CurrentUser = Depends(logado_required),
    db: Session = Depends(get_db),
) -> TokenResponse:
    return AuthService(db).trocar_senha(usuario.id, dados.senha_atual, dados.nova_senha)

@router.get("/primeiro-acesso/{token}", response_model=EspiadaDoLinkResponse, dependencies=[Depends(sem_cache)])
def espiar_primeiro_acesso(token: str, db: Session = Depends(get_db)) -> EspiadaDoLinkResponse:
    return OnboardingService(db).espiar_link(token)

@router.post("/patient-access", response_model=OnboardingTokenResponse, dependencies=[Depends(sem_cache)])
def abrir_sessao_de_onboarding(dados: PatientAccessRequest, db: Session = Depends(get_db)) -> OnboardingTokenResponse:
    return OnboardingService(db).abrir_sessao(dados.token)

@router.put("/completar-cadastro", response_model=CadastroDoPacienteResponse)
def completar_cadastro(
    dados: CompletarCadastroRequest,
    sessao: SessaoDeOnboarding = Depends(get_onboarding_session),
    db: Session = Depends(get_db),
) -> CadastroDoPacienteResponse:
    return OnboardingService(db).completar_cadastro(sessao, dados)

@router.post("/definir-senha", response_model=TokenResponse, dependencies=[Depends(sem_cache)])
def definir_senha(
    dados: DefinirSenhaRequest,
    sessao: SessaoDeOnboarding = Depends(get_onboarding_session),
    db: Session = Depends(get_db),
) -> TokenResponse:
    return OnboardingService(db).definir_senha(sessao, dados.nova_senha)

@router.post("/esqueci-senha", response_model=MensagemResponse, status_code=status.HTTP_202_ACCEPTED)
def esqueci_senha(
    dados: EsqueciSenhaRequest, tarefas: BackgroundTasks, db: Session = Depends(get_db)
) -> MensagemResponse:
    email = PasswordResetService(db).pedir_redefinicao(dados.email)
    # em segundo plano: esperar o SMTP só quando o e-mail existe faria do tempo de resposta um oráculo
    if email is not None:
        tarefas.add_task(enviar_email, email)
    return MensagemResponse(mensagem=RESPOSTA_DO_PEDIDO)

@router.post("/redefinir-senha/{token}", status_code=status.HTTP_204_NO_CONTENT)
def redefinir_senha(token: str, dados: RedefinirSenhaRequest, db: Session = Depends(get_db)) -> None:
    PasswordResetService(db).redefinir_senha(token, dados.nova_senha)
