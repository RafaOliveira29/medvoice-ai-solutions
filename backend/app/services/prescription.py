from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app.repositories.prescription import PrescriptionRepository
from app.repositories.consultation import ConsultationRepository
from app.schemas.auth import CurrentUser
from app.schemas.prescription import PrescriptionCreate, PrescriptionUpdate

class PrescriptionService:
    def __init__(self, db: Session):
        self.repository = PrescriptionRepository(db)
        self.consultation_repository = ConsultationRepository(db)

    def get_all_prescriptions(self):
        return self.repository.get_all()

    def get_prescription_by_id(self, prescription_id: int):
        prescription = self.repository.get_by_id(prescription_id)
        if not prescription:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Receita não encontrada"
            )
        return prescription

    def get_prescriptions_by_patient(self, patient_id: int):
        from app.services.patient import PatientService

        patient_service = PatientService(self.repository.db)
        patient = patient_service.get_patient_by_id(patient_id)
        return patient.receitas

    def create_prescription(self, prescription: PrescriptionCreate, usuario: CurrentUser):
        from app.services.patient import PatientService

        patient_service = PatientService(self.repository.db)
        patient_service.get_patient_by_id(prescription.paciente_id)

        db_prescription = self.repository.create(prescription, medico_id=usuario.id)

        if prescription.consultation_ids is not None:
            consultations = self._resolve_consultations(
                db_prescription.paciente_id, prescription.consultation_ids
            )
            self.repository.set_consultations(db_prescription, consultations)

        return db_prescription

    def update_prescription(self, prescription_id: int, prescription_update: PrescriptionUpdate):
        db_prescription = self.get_prescription_by_id(prescription_id)

        update_data = prescription_update.model_dump(exclude_unset=True)
        consultation_ids = update_data.pop("consultation_ids", None)

        if update_data:
            self.repository.update(db_prescription, update_data)

        if consultation_ids is not None:
            consultations = self._resolve_consultations(
                db_prescription.paciente_id, consultation_ids
            )
            self.repository.set_consultations(db_prescription, consultations)

        return db_prescription

    def delete_prescription(self, prescription_id: int):
        db_prescription = self.get_prescription_by_id(prescription_id)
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
