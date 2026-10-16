from fastapi import APIRouter, Depends, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import logado_required
from app.dependencies.cache import sem_cache
from app.schemas.auth import CurrentUser, TokenResponse, TrocaSenhaRequest
from app.services.auth import AuthService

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
