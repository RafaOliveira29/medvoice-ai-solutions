from datetime import date
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import require_paciente
from app.models.enums import StatusAgendamento
from app.models.exam_result import ExamResult
from app.routers.exam_result import nome_do_resultado
from app.utils.documento import resposta_do_pdf
from app.schemas.appointment import AppointmentResponse, AppointmentStatusUpdate, MeAppointmentCreate
from app.schemas.auth import CurrentUser
from app.schemas.exam_result import MeExamResultResponse, TituloDoResultado
from app.schemas.me import MeConsultationResponse, MeExamRequestResponse, MePatientResponse, MePatientUpdate
from app.services.appointment import AppointmentService
from app.services.exam_result import EnvioDeResultado, ExamResultService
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

@router.get("/exam-results", response_model=list[MeExamResultResponse])
def read_my_exam_results(
    usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> list[ExamResult]:
    return ExamResultService(db).resultados_da_sessao(usuario)

@router.post("/exam-results", response_model=MeExamResultResponse, status_code=status.HTTP_201_CREATED)
def create_my_exam_result(
    file: UploadFile = File(...),
    titulo: Annotated[Optional[TituloDoResultado], Form()] = None,
    exam_request_item_id: Annotated[Optional[int], Form()] = None,
    usuario: CurrentUser = Depends(require_paciente),
    db: Session = Depends(get_db),
) -> ExamResult:
    envio = EnvioDeResultado(file.file, file.size, file.filename, titulo, exam_request_item_id)
    return ExamResultService(db).anexar_pela_sessao(envio, usuario)

# rota de download com id: o service confere o id contra o prontuário da sessão, e o de outro paciente é 404
@router.get("/exam-results/{exam_result_id}/arquivo", response_class=FileResponse)
def read_my_exam_result_file(
    exam_result_id: int, usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> FileResponse:
    caminho = ExamResultService(db).arquivo_da_sessao(exam_result_id, usuario)
    return resposta_do_pdf(caminho, nome_do_resultado(exam_result_id))

# rota de ação com id: o service confere o id contra o prontuário da sessão, e o de outro paciente é 404
@router.delete("/exam-results/{exam_result_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_my_exam_result(
    exam_result_id: int, usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> None:
    ExamResultService(db).excluir_pela_sessao(exam_result_id, usuario)

@router.get("/appointments", response_model=list[AppointmentResponse])
def read_my_appointments(
    data_inicio: date,
    data_fim: date,
    situacoes: list[StatusAgendamento] = Query([], alias="status"),
    usuario: CurrentUser = Depends(require_paciente),
    db: Session = Depends(get_db),
) -> list[AppointmentResponse]:
    return AppointmentService(db).listar_do_paciente(usuario, data_inicio, data_fim, tuple(situacoes))

@router.post("/appointments", response_model=AppointmentResponse, status_code=status.HTTP_201_CREATED)
def create_my_appointment(
    dados: MeAppointmentCreate, usuario: CurrentUser = Depends(require_paciente), db: Session = Depends(get_db)
) -> AppointmentResponse:
    return AppointmentService(db).agendar_pelo_paciente(dados, usuario)

# rota de ação com id: o service confere o id contra o prontuário da sessão antes de qualquer outra coisa
@router.patch("/appointments/{appointment_id}/status", response_model=AppointmentResponse)
def update_my_appointment_status(
    appointment_id: int,
    dados: AppointmentStatusUpdate,
    usuario: CurrentUser = Depends(require_paciente),
    db: Session = Depends(get_db),
) -> AppointmentResponse:
    return AppointmentService(db).mudar_status_do_paciente(appointment_id, dados.status, usuario)
