from sqlalchemy.orm import Session
from app.models.prescription import Prescription, PrescriptionItem
from app.schemas.prescription import PrescriptionCreate, PrescriptionItemIn

def montar_itens(itens: list[PrescriptionItemIn]) -> list[PrescriptionItem]:
    return [
        PrescriptionItem(ordem=ordem, medicamento=item.medicamento, posologia=item.posologia)
        for ordem, item in enumerate(itens)
    ]

class PrescriptionRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_by_medico(self, medico_id: int, limit: int, offset: int) -> list[Prescription]:
        return (
            self.db.query(Prescription)
            .filter(Prescription.medico_id == medico_id)
            .order_by(Prescription.data.desc(), Prescription.id.desc())
            .limit(limit)
            .offset(offset)
            .all()
        )

    def get_by_id(self, prescription_id: int):
        return self.db.query(Prescription).filter(Prescription.id == prescription_id).first()

    def get_by_paciente_id(self, paciente_id: int):
        return self.db.query(Prescription).filter(Prescription.paciente_id == paciente_id).all()

    def create(self, prescription: PrescriptionCreate, medico_id: int):
        db_prescription = Prescription(
            paciente_id=prescription.paciente_id,
            medico_id=medico_id,
            titulo=prescription.titulo,
            conteudo=prescription.conteudo,
            itens=montar_itens(prescription.itens),
        )
        self.db.add(db_prescription)
        self.db.commit()
        self.db.refresh(db_prescription)
        return db_prescription

    def update(self, db_prescription: Prescription, update_data: dict):
        for key, value in update_data.items():
            setattr(db_prescription, key, value)
        self.db.commit()
        self.db.refresh(db_prescription)
        return db_prescription

    def set_consultations(self, db_prescription: Prescription, consultations: list):
        db_prescription.consultas = consultations
        self.db.commit()
        self.db.refresh(db_prescription)
        return db_prescription

    def delete(self, db_prescription: Prescription):
        self.db.delete(db_prescription)
        self.db.commit()
