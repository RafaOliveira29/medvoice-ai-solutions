from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_paciente
from app.schemas.auth import CurrentUser
from app.schemas.me import MeConsultationResponse, MePatientResponse, MePatientUpdate
from app.services.me import MeService

# o guard no próprio router: uma rota nova aqui já nasce só para o paciente, sem depender de lembrar o parâmetro
router = APIRouter(prefix="/me", tags=["me"], dependencies=[Depends(require_paciente)])

@router.get("/patient", response_model=MePatientResponse)
def read_my_patient(
    usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> MePatientResponse:
    return MeService(db).ver_cadastro(usuario)

@router.put("/patient", response_model=MePatientResponse)
def update_my_patient(
    dados: MePatientUpdate, usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> MePatientResponse:
    return MeService(db).atualizar_cadastro(usuario, dados)

@router.get("/consultations", response_model=list[MeConsultationResponse])
def read_my_consultations(
    usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> list[MeConsultationResponse]:
    return MeService(db).consultas_liberadas(usuario)
