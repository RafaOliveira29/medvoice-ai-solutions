from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.repositories.patient import PatientRepository
from app.schemas.patient import PatientCreate, PatientUpdate
from app.utils.file_handler import apagar_audio

class PatientService:
    def __init__(self, db: Session):
        self.repository = PatientRepository(db)

    def get_all_patients(self):
        return self.repository.get_all()

    def get_patient_by_id(self, patient_id: int):
        patient = self.repository.get_by_id(patient_id)
        if not patient:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Paciente não encontrado"
            )
        return patient

    def create_patient(self, patient: PatientCreate):
        normalized = patient.model_copy(update={"email": self._normalize_email(patient.email)})
        try:
            return self.repository.create(normalized)
        except IntegrityError:
            raise self._duplicate_email_error()

    def update_patient(self, patient_id: int, patient_update: PatientUpdate):
        db_patient = self.get_patient_by_id(patient_id)
        update_data = patient_update.model_dump(exclude_unset=True)
        if "email" in update_data:
            update_data["email"] = self._normalize_email(update_data["email"])
        try:
            return self.repository.update(db_patient, update_data)
        except IntegrityError:
            raise self._duplicate_email_error()

    def delete_patient(self, patient_id: int):
        db_patient = self.get_patient_by_id(patient_id)
        audios = [consulta.audio_path for consulta in db_patient.consultas if consulta.audio_path]
        self.repository.delete(db_patient)
        # a cascata apaga as consultas no banco; as gravações delas saem do disco só depois do commit
        for audio_path in audios:
            apagar_audio(audio_path)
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
