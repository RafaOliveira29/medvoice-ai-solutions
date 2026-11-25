from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.exceptions import BusinessRuleError, NotFoundError
from app.models.patient import Patient
from app.repositories.patient import PatientRepository
from app.schemas.auth import CurrentUser
from app.schemas.patient import BuscaPacientesResponse, PatientCreate, PatientListResponse, PatientUpdate
from app.services.policies import MENSAGEM_PACIENTE_NAO_ENCONTRADO, assert_pode_ver_cadastro, assert_pode_ver_paciente

MENSAGEM_PACIENTE_COM_HISTORICO = "Paciente com histórico clínico não pode ser excluído"

class PatientService:
    def __init__(self, db: Session):
        self.repository = PatientRepository(db)

    def get_all_patients(self):
        return self.repository.get_all()

    def buscar_pacientes(self, termo: Optional[str], limit: int, offset: int) -> BuscaPacientesResponse:
        nome = termo.strip() if termo else ""
        total, pacientes = self.repository.buscar_por_nome(nome or None, limit, offset)
        return BuscaPacientesResponse(
            total=total, resultados=[PatientListResponse.model_validate(paciente) for paciente in pacientes]
        )

    def get_patient_by_id(self, patient_id: int, usuario: CurrentUser) -> Patient:
        # a política vem antes da busca: o paciente nem chega a saber se o outro prontuário existe
        assert_pode_ver_paciente(usuario, patient_id)
        patient = self.repository.get_by_id(patient_id)
        if not patient:
            raise NotFoundError(MENSAGEM_PACIENTE_NAO_ENCONTRADO)
        return patient

    # o guard do cadastro: abre a ficha para nome e contato, sem passar pela regra do prontuário do get_patient_by_id
    def get_cadastro_by_id(self, patient_id: int, usuario: CurrentUser) -> Patient:
        assert_pode_ver_cadastro(usuario)
        patient = self.repository.get_by_id(patient_id)
        if not patient:
            raise NotFoundError(MENSAGEM_PACIENTE_NAO_ENCONTRADO)
        return patient

    def create_patient(self, patient: PatientCreate):
        normalized = patient.model_copy(update={"email": self._normalize_email(patient.email)})
        try:
            return self.repository.create(normalized)
        except IntegrityError:
            raise self._duplicate_email_error()

    def update_patient(self, patient_id: int, patient_update: PatientUpdate, usuario: CurrentUser) -> Patient:
        db_patient = self.get_cadastro_by_id(patient_id, usuario)
        update_data = patient_update.model_dump(exclude_unset=True)
        if "email" in update_data:
            update_data["email"] = self._normalize_email(update_data["email"])
        try:
            return self.repository.update(db_patient, update_data)
        except IntegrityError:
            raise self._duplicate_email_error()

    # a exclusão desfaz um cadastro feito por engano: o histórico clínico, de qualquer médico, a clínica guarda
    def delete_patient(self, patient_id: int, usuario: CurrentUser) -> dict[str, str]:
        assert_pode_ver_cadastro(usuario)
        # a ficha travada segura a consulta criada no mesmo instante: sem isso, a cascata a apagaria sem ser vista
        db_patient = self.repository.get_by_id_para_atualizar(patient_id)
        if db_patient is None:
            raise NotFoundError(MENSAGEM_PACIENTE_NAO_ENCONTRADO)
        if self.repository.tem_historico(patient_id):
            raise BusinessRuleError(MENSAGEM_PACIENTE_COM_HISTORICO)
        self.repository.delete(db_patient)
        return {"detail": "Paciente excluído com sucesso"}

    @staticmethod
    def _normalize_email(email: Optional[str]) -> Optional[str]:
        return email.strip().lower() if email else None

    @staticmethod
    def _duplicate_email_error() -> HTTPException:
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe um paciente com este e-mail."
        )
