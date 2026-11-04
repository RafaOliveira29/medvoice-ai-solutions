from datetime import datetime
from sqlalchemy import update
from sqlalchemy.orm import Session, joinedload
from app.models.consultation import Consultation
from app.models.enums import CausaErroProcessamento, OrigemConsulta, StatusConsulta
from app.schemas.consultation import ConsultationCreate, ConsultationImport

class ConsultationRepository:
    def __init__(self, db: Session):
        self.db = db
        
    def get_by_medico(self, medico_id: int, limit: int, offset: int) -> list[Consultation]:
        return (
            self.db.query(Consultation)
            .filter(Consultation.medico_id == medico_id)
            .order_by(Consultation.data.desc(), Consultation.id.desc())
            .limit(limit)
            .offset(offset)
            .all()
        )

    def get_by_paciente_id(self, paciente_id: int):
        return self.db.query(Consultation).filter(Consultation.paciente_id == paciente_id).all()

    def get_liberadas_do_paciente(self, paciente_id: int) -> list[Consultation]:
        return (
            self.db.query(Consultation)
            .options(joinedload(Consultation.medico))
            .filter(Consultation.paciente_id == paciente_id, Consultation.liberado_em.isnot(None))
            .order_by(Consultation.data.desc(), Consultation.id.desc())
            .all()
        )
        
    def create(self, consultation: ConsultationCreate, medico_id: int):
        db_consultation = self.adicionar(consultation, medico_id)
        self.db.commit()
        self.db.refresh(db_consultation)
        return db_consultation

    # sem commit: serve quando a consulta nasce na mesma transação de outra escrita
    def adicionar(self, consultation: ConsultationCreate, medico_id: int) -> Consultation:
        db_consultation = Consultation(paciente_id=consultation.paciente_id, medico_id=medico_id)
        self.db.add(db_consultation)
        self.db.flush()
        return db_consultation

    def importar(self, paciente_id: int, medico_id: int, dados: ConsultationImport, data: datetime) -> Consultation:
        db_consultation = Consultation(
            paciente_id=paciente_id,
            medico_id=medico_id,
            data=data,
            status=StatusConsulta.FINALIZADA,
            origem=OrigemConsulta.IMPORTADO,
            laudo=dados.laudo,
            titulo=dados.titulo,
            clinica_origem=dados.clinica_origem,
            medico_externo=dados.medico_externo,
            data_documento=dados.data_documento,
        )
        self.db.add(db_consultation)
        self.db.commit()
        self.db.refresh(db_consultation)
        return db_consultation

    def get_by_id(self, consultation_id: int):
        return self.db.query(Consultation).filter(Consultation.id == consultation_id).first()

    def update(self, db_consultation: Consultation, update_data: dict):
        for key, value in update_data.items():
            setattr(db_consultation, key, value)
        self.db.commit()
        self.db.refresh(db_consultation)
        return db_consultation

    def set_prescriptions(self, db_consultation: Consultation, prescriptions: list):
        db_consultation.receitas = prescriptions
        self.db.commit()
        self.db.refresh(db_consultation)
        return db_consultation

    def delete(self, db_consultation: Consultation):
        self.db.delete(db_consultation)
        self.db.commit()

    def encerrar_processamentos_interrompidos(self) -> int:
        resultado = self.db.execute(
            update(Consultation)
            .where(Consultation.status == StatusConsulta.PROCESSANDO)
            .values(status=StatusConsulta.ERRO_PROCESSAMENTO, erro_detalhe=CausaErroProcessamento.INTERROMPIDO)
        )
        self.db.commit()
        return resultado.rowcount
