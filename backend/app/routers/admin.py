from typing import Optional
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_admin
from app.dependencies.cache import sem_cache
from app.models.enums import Papel
from app.schemas.access import AccessLinkResponse
from app.schemas.admin import AdminUserCreate, AdminUserResponse, AdminUserUpdate, PainelResponse
from app.schemas.auth import CurrentUser
from app.schemas.horarios import HorariosDoMedico
from app.schemas.specialty import CodigoEspecialidade, SpecialtyResponse, SpecialtyWrite
from app.services.admin import AdminService
from app.services.specialty import SpecialtyService

# o guard no próprio router, como o do portal: rota nova aqui já nasce só para o administrador
router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])

@router.get("/users", response_model=list[AdminUserResponse])
def read_users(
    role: Optional[Papel] = None,
    ativo: Optional[bool] = None,
    usuario: CurrentUser = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[AdminUserResponse]:
    return AdminService(db).listar(usuario, role, ativo)

@router.get("/users/{user_id}", response_model=AdminUserResponse)
def read_user(
    user_id: int, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> AdminUserResponse:
    return AdminService(db).ver(user_id, usuario)

@router.post("/users", response_model=AdminUserResponse, status_code=status.HTTP_201_CREATED)
def create_user(
    dados: AdminUserCreate, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> AdminUserResponse:
    return AdminService(db).criar(dados, usuario)

@router.put("/users/{user_id}", response_model=AdminUserResponse)
def update_user(
    user_id: int, dados: AdminUserUpdate, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> AdminUserResponse:
    return AdminService(db).editar(user_id, dados, usuario)

@router.post("/users/{user_id}/inativar", response_model=AdminUserResponse)
def deactivate_user(
    user_id: int, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> AdminUserResponse:
    return AdminService(db).inativar(user_id, usuario)

@router.post("/users/{user_id}/ativar", response_model=AdminUserResponse)
def activate_user(
    user_id: int, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> AdminUserResponse:
    return AdminService(db).ativar(user_id, usuario)

@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: int,
    confirmacao: Optional[str] = None,
    usuario: CurrentUser = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    AdminService(db).excluir(user_id, confirmacao, usuario)

@router.post(
    "/users/{user_id}/link-de-senha",
    response_model=AccessLinkResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(sem_cache)],
)
def create_password_link(
    user_id: int, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> AccessLinkResponse:
    return AdminService(db).gerar_link_de_senha(user_id, usuario)

@router.get("/users/{user_id}/horarios", response_model=HorariosDoMedico)
def read_schedule(
    user_id: int, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> HorariosDoMedico:
    return AdminService(db).ver_horarios(user_id, usuario)

@router.put("/users/{user_id}/horarios", response_model=HorariosDoMedico)
def update_schedule(
    user_id: int, dados: HorariosDoMedico, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> HorariosDoMedico:
    return AdminService(db).definir_horarios(user_id, dados, usuario)

@router.get("/painel", response_model=PainelResponse)
def read_dashboard(usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)) -> PainelResponse:
    return AdminService(db).painel(usuario)

@router.get("/especialidades", response_model=list[SpecialtyResponse])
def read_specialties(usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)) -> list[SpecialtyResponse]:
    return SpecialtyService(db).listar(usuario)

@router.post("/especialidades", response_model=SpecialtyResponse, status_code=status.HTTP_201_CREATED)
def create_specialty(
    dados: SpecialtyWrite, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> SpecialtyResponse:
    return SpecialtyService(db).criar(dados, usuario)

@router.put("/especialidades/{code}", response_model=SpecialtyResponse)
def rename_specialty(
    code: CodigoEspecialidade,
    dados: SpecialtyWrite,
    usuario: CurrentUser = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SpecialtyResponse:
    return SpecialtyService(db).renomear(code, dados, usuario)

@router.post("/especialidades/{code}/inativar", response_model=SpecialtyResponse)
def deactivate_specialty(
    code: CodigoEspecialidade, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> SpecialtyResponse:
    return SpecialtyService(db).inativar(code, usuario)

@router.post("/especialidades/{code}/ativar", response_model=SpecialtyResponse)
def activate_specialty(
    code: CodigoEspecialidade, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> SpecialtyResponse:
    return SpecialtyService(db).ativar(code, usuario)

@router.delete("/especialidades/{code}", status_code=status.HTTP_204_NO_CONTENT)
def delete_specialty(
    code: CodigoEspecialidade, usuario: CurrentUser = Depends(require_admin), db: Session = Depends(get_db)
) -> None:
    SpecialtyService(db).excluir(code, usuario)
