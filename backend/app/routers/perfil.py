from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_staff
from app.schemas.auth import CurrentUser
from app.schemas.perfil import PerfilResponse, PerfilUpdate
from app.services.perfil import PerfilService

# a conta da sessão, sem id na URL; o guard no próprio router: rota nova aqui já nasce só para a equipe
router = APIRouter(prefix="/perfil", tags=["perfil"], dependencies=[Depends(require_staff)])

@router.get("", response_model=PerfilResponse)
def read_perfil(usuario: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)) -> PerfilResponse:
    return PerfilService(db).ler(usuario)

@router.put("", response_model=PerfilResponse)
def update_perfil(
    dados: PerfilUpdate, usuario: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)
) -> PerfilResponse:
    return PerfilService(db).alterar(usuario, dados)
