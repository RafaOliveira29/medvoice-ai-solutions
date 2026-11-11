from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app.exceptions import InvalidDataError, NotFoundError
from app.models.prescription import Prescription
from app.repositories.prescription import PrescriptionRepository, montar_itens
from app.repositories.consultation import ConsultationRepository
from app.schemas.auth import CurrentUser
from app.schemas.prescription import MENSAGEM_RECEITA_VAZIA, PrescriptionCreate, PrescriptionUpdate, tem_observacoes
from app.services.policies import MENSAGEM_RECEITA_NAO_ENCONTRADA, assert_pode_editar_receita, assert_pode_ver_receita

class PrescriptionService:
    def __init__(self, db: Session):
        self.repository = PrescriptionRepository(db)
        self.consultation_repository = ConsultationRepository(db)

    def get_prescriptions_by_medico(self, usuario: CurrentUser, limit: int, offset: int) -> list[Prescription]:
        return self.repository.get_by_medico(usuario.id, limit, offset)

    def get_prescription_by_id(self, prescription_id: int, usuario: CurrentUser) -> Prescription:
        prescription = self.repository.get_by_id(prescription_id)
        if not prescription:
            raise NotFoundError(MENSAGEM_RECEITA_NAO_ENCONTRADA)
        assert_pode_ver_receita(usuario, prescription)
        return prescription

    def get_prescription_to_edit(self, prescription_id: int, usuario: CurrentUser) -> Prescription:
        prescription = self.get_prescription_by_id(prescription_id, usuario)
        assert_pode_editar_receita(usuario, prescription)
        return prescription

    def get_prescriptions_by_patient(self, patient_id: int, usuario: CurrentUser) -> list[Prescription]:
        from app.services.patient import PatientService

        patient_service = PatientService(self.repository.db)
        patient = patient_service.get_patient_by_id(patient_id, usuario)
        return patient.receitas

    def create_prescription(self, prescription: PrescriptionCreate, usuario: CurrentUser) -> Prescription:
        from app.services.patient import PatientService

        patient_service = PatientService(self.repository.db)
        patient_service.get_patient_by_id(prescription.paciente_id, usuario)

        db_prescription = self.repository.create(prescription, medico_id=usuario.id)

        if prescription.consultation_ids is not None:
            consultations = self._resolve_consultations(
                db_prescription.paciente_id, prescription.consultation_ids
            )
            self.repository.set_consultations(db_prescription, consultations)

        return db_prescription

    def update_prescription(
        self, prescription_id: int, prescription_update: PrescriptionUpdate, usuario: CurrentUser
    ) -> Prescription:
        db_prescription = self.get_prescription_to_edit(prescription_id, usuario)

        update_data = prescription_update.model_dump(exclude_unset=True)
        consultation_ids = update_data.pop("consultation_ids", None)
        update_data.pop("itens", None)
        if prescription_update.itens is not None:
            update_data["itens"] = montar_itens(prescription_update.itens)
        # a regra vale para o resultado da edição: tirar os itens de uma receita sem observações a deixaria vazia
        itens_finais = update_data.get("itens", db_prescription.itens)
        conteudo_final = update_data.get("conteudo", db_prescription.conteudo)
        if not itens_finais and not tem_observacoes(conteudo_final):
            raise InvalidDataError(MENSAGEM_RECEITA_VAZIA)

        if update_data:
            self.repository.update(db_prescription, update_data)

        if consultation_ids is not None:
            consultations = self._resolve_consultations(
                db_prescription.paciente_id, consultation_ids
            )
            self.repository.set_consultations(db_prescription, consultations)

        return db_prescription

    def delete_prescription(self, prescription_id: int, usuario: CurrentUser) -> dict[str, str]:
        db_prescription = self.get_prescription_to_edit(prescription_id, usuario)
        self.repository.delete(db_prescription)
        return {"detail": "Receita excluída com sucesso"}

    def _resolve_consultations(self, paciente_id: int, consultation_ids: list):
        consultations = []
        for consultation_id in consultation_ids:
            consultation = self.consultation_repository.get_by_id(consultation_id)
            if not consultation:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Consulta {consultation_id} não encontrada"
                )
            if consultation.paciente_id != paciente_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"A consulta {consultation_id} pertence a outro paciente"
                )
            consultations.append(consultation)
        return consultations
