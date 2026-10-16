from typing import Optional
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.models.patient import Patient
from app.schemas.patient import PatientCreate

class PatientRepository:
    def __init__(self, db: Session):
        self.db = db
        
    def get_all(self):
        return self.db.query(Patient).all()
        
    def get_by_id(self, patient_id: int):
        return self.db.query(Patient).filter(Patient.id == patient_id).first()

    def get_by_user_id(self, user_id: int) -> Optional[Patient]:
        return self.db.query(Patient).filter(Patient.user_id == user_id).first()

    # populate_existing: quem esperou a trava relê a ficha já com o vínculo que o pedido anterior gravou
    def get_by_id_para_atualizar(self, patient_id: int) -> Optional[Patient]:
        return (
            self.db.query(Patient)
            .filter(Patient.id == patient_id)
            .with_for_update()
            .populate_existing()
            .first()
        )

    def create(self, patient: PatientCreate):
        db_patient = Patient(**patient.model_dump())
        self.db.add(db_patient)
        self._commit()
        self.db.refresh(db_patient)
        return db_patient

    def vincular_conta(self, db_patient: Patient, user_id: int) -> None:
        db_patient.user_id = user_id
        self.db.flush()

    def update(self, db_patient: Patient, update_data: dict):
        for key, value in update_data.items():
            setattr(db_patient, key, value)
        self._commit()
        self.db.refresh(db_patient)
        return db_patient

    def delete(self, db_patient: Patient):
        self.db.delete(db_patient)
        self.db.commit()

    def _commit(self) -> None:
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            raise
