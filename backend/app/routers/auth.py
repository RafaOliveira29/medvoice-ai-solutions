from fastapi import APIRouter, Depends, Response
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import logado_required
from app.schemas.auth import CurrentUser, TokenResponse
from app.services.auth import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])

def _sem_cache(response: Response) -> None:
    # resposta que carrega token não pode ficar em cache de navegador nem de proxy (RFC 6749, 5.1)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"

@router.post("/login", response_model=TokenResponse)
def login(
    response: Response, form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)
) -> TokenResponse:
    _sem_cache(response)
    return AuthService(db).login(form.username, form.password)

@router.get("/me", response_model=CurrentUser)
def me(usuario: CurrentUser = Depends(logado_required)) -> CurrentUser:
    return usuario
