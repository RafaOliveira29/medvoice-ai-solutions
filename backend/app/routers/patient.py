from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from sqlalchemy.orm import Session
from typing import Annotated, List, Optional

from app.database import get_db
from app.dependencies.auth import require_cadastro, require_exclusao_de_ficha, require_medico, require_staff
from app.dependencies.cache import sem_cache
from app.dependencies.paginacao import LIMITE_MAXIMO
from app.routers.consultation import LIMITE_PADRAO_DA_BUSCA, OFFSET_MAXIMO_DA_BUSCA
from app.schemas.access import AccessLinkResponse
from app.schemas.auth import CurrentUser
from app.schemas.patient import BuscaPacientesResponse, PatientResponse, PatientCreate, PatientUpdate, PatientListResponse
from app.schemas.consultation import (
    ConsultationImport,
    ConsultationResponse,
    DataDoDocumento,
    MedicoExterno,
    TextoDoDocumento,
)
from app.schemas.exam_request import ExamRequestResponse
from app.schemas.exam_result import ExamResultResponse, TituloDoResultado
from app.schemas.prescription import PrescriptionResponse
from app.services.access import AccessService
from app.services.consultation import ConsultationService, PdfDoLaudo
from app.services.exam_request import ExamRequestService
from app.services.exam_result import EnvioDeResultado, ExamResultService
from app.services.patient import PatientService
from app.services.prescription import PrescriptionService

router = APIRouter(prefix="/patients", tags=["patients"])

@router.post("/", response_model=PatientResponse, status_code=status.HTTP_201_CREATED)
def create_patient(
    patient: PatientCreate, usuario: CurrentUser = Depends(require_cadastro), db: Session = Depends(get_db)
):
    service = PatientService(db)
    return service.create_patient(patient)

@router.get("/", response_model=List[PatientListResponse])
def read_patients(usuario: CurrentUser = Depends(require_cadastro), db: Session = Depends(get_db)):
    service = PatientService(db)
    return service.get_all_patients()

# antes de /{patient_id}: declarada depois, "busca" casaria como id e a rota responderia 422
@router.get("/busca", response_model=BuscaPacientesResponse)
def search_patients(
    termo: Optional[str] = Query(None, max_length=100),
    limit: int = Query(LIMITE_PADRAO_DA_BUSCA, ge=1, le=LIMITE_MAXIMO),
    offset: int = Query(0, ge=0, le=OFFSET_MAXIMO_DA_BUSCA),
    usuario: CurrentUser = Depends(require_cadastro),
    db: Session = Depends(get_db),
) -> BuscaPacientesResponse:
    return PatientService(db).buscar_pacientes(termo, limit, offset)

@router.get("/{patient_id}", response_model=PatientResponse)
def read_patient(patient_id: int, usuario: CurrentUser = Depends(require_cadastro), db: Session = Depends(get_db)):
    service = PatientService(db)
    return service.get_cadastro_by_id(patient_id, usuario)

@router.get("/{patient_id}/consultations", response_model=List[ConsultationResponse])
def read_patient_consultations(
    patient_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = PatientService(db)
    patient = service.get_patient_by_id(patient_id, usuario)
    return patient.consultas

@router.post(
    "/{patient_id}/consultations/import",
    response_model=ConsultationResponse,
    status_code=status.HTTP_201_CREATED,
)
def import_consultation(
    patient_id: int,
    titulo: Annotated[TextoDoDocumento, Form()],
    clinica_origem: Annotated[TextoDoDocumento, Form()],
    data_documento: Annotated[DataDoDocumento, Form()],
    file: UploadFile = File(...),
    medico_externo: Annotated[Optional[MedicoExterno], Form()] = None,
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
) -> ConsultationResponse:
    dados = ConsultationImport(
        titulo=titulo, clinica_origem=clinica_origem, medico_externo=medico_externo, data_documento=data_documento
    )
    pdf = PdfDoLaudo(file.file, file.size, file.filename)
    return ConsultationService(db).importar_laudo(patient_id, dados, pdf, usuario)

@router.get("/{patient_id}/prescriptions", response_model=List[PrescriptionResponse])
def read_patient_prescriptions(
    patient_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    service = PrescriptionService(db)
    return service.get_prescriptions_by_patient(patient_id, usuario)

@router.get("/{patient_id}/exam-requests", response_model=List[ExamRequestResponse])
def read_patient_exam_requests(
    patient_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
):
    return ExamRequestService(db).get_exam_requests_by_patient(patient_id, usuario)

@router.post("/{patient_id}/exam-results", response_model=ExamResultResponse, status_code=status.HTTP_201_CREATED)
def create_patient_exam_result(
    patient_id: int,
    file: UploadFile = File(...),
    titulo: Annotated[Optional[TituloDoResultado], Form()] = None,
    exam_request_item_id: Annotated[Optional[int], Form()] = None,
    usuario: CurrentUser = Depends(require_medico),
    db: Session = Depends(get_db),
) -> ExamResultResponse:
    envio = EnvioDeResultado(file.file, file.size, file.filename, titulo, exam_request_item_id)
    return ExamResultService(db).anexar_pela_equipe(patient_id, envio, usuario)

@router.get("/{patient_id}/exam-results", response_model=List[ExamResultResponse])
def read_patient_exam_results(
    patient_id: int, usuario: CurrentUser = Depends(require_medico), db: Session = Depends(get_db)
) -> list[ExamResultResponse]:
    return ExamResultService(db).get_exam_results_by_patient(patient_id, usuario)

@router.post(
    "/{patient_id}/access-link",
    response_model=AccessLinkResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(sem_cache)],
)
def create_access_link(
    patient_id: int, usuario: CurrentUser = Depends(require_staff), db: Session = Depends(get_db)
) -> AccessLinkResponse:
    return AccessService(db).liberar_acesso(patient_id, usuario)

@router.put("/{patient_id}", response_model=PatientResponse)
def update_patient(
    patient_id: int,
    patient: PatientUpdate,
    usuario: CurrentUser = Depends(require_cadastro),
    db: Session = Depends(get_db),
):
    service = PatientService(db)
    return service.update_patient(patient_id, patient, usuario)

@router.delete("/{patient_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_patient(
    patient_id: int, usuario: CurrentUser = Depends(require_exclusao_de_ficha), db: Session = Depends(get_db)
):
    service = PatientService(db)
    service.delete_patient(patient_id, usuario)
