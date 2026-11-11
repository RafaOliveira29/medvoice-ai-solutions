from datetime import date
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_paciente
from app.schemas.appointment import AppointmentResponse, AppointmentStatusUpdate, MeAppointmentCreate
from app.schemas.auth import CurrentUser
from app.schemas.me import MeConsultationResponse, MeExamRequestResponse, MePatientResponse, MePatientUpdate
from app.services.appointment import AppointmentService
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

@router.get("/exam-requests", response_model=list[MeExamRequestResponse])
def read_my_exam_requests(
    usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> list[MeExamRequestResponse]:
    return MeService(db).pedidos_de_exame(usuario)

@router.get("/appointments", response_model=list[AppointmentResponse])
def read_my_appointments(
    data_inicio: date,
    data_fim: date,
    usuario: CurrentUser = Depends(require_paciente),
    db: Session = Depends(get_db),
) -> list[AppointmentResponse]:
    return AppointmentService(db).listar_do_paciente(usuario, data_inicio, data_fim)

@router.post("/appointments", response_model=AppointmentResponse, status_code=status.HTTP_201_CREATED)
def create_my_appointment(
    dados: MeAppointmentCreate, usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> AppointmentResponse:
    return AppointmentService(db).agendar_pelo_paciente(dados, usuario)

# a única rota do portal com id: o service confere o id contra o prontuário da sessão antes de qualquer outra coisa
@router.patch("/appointments/{appointment_id}/status", response_model=AppointmentResponse)
def update_my_appointment_status(
    appointment_id: int,
    dados: AppointmentStatusUpdate,
    usuario: CurrentUser = Depends(require_paciente),
    db: Session = Depends(get_db),
) -> AppointmentResponse:
    return AppointmentService(db).mudar_status_do_paciente(appointment_id, dados.status, usuario)
