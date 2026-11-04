from datetime import datetime
from typing import Any, Optional
from sqlalchemy import ColumnElement, Row, func, literal_column, select, update
from sqlalchemy.orm import Session, joinedload
from app.models.consultation import CONFIGURACAO_DA_BUSCA, LAUDO_INDEXADO, Consultation
from app.models.enums import CausaErroProcessamento, OrigemConsulta, StatusConsulta
from app.models.patient import Patient
from app.schemas.consultation import ConsultationCreate, ConsultationImport

CONFIGURACAO = literal_column(CONFIGURACAO_DA_BUSCA)
OPCOES_DO_TRECHO = "StartSel=[[, StopSel=]]"

def _consulta_da_busca(termo: str) -> ColumnElement[Any]:
    return func.plainto_tsquery(CONFIGURACAO, termo)

def _condicoes_da_busca(termo: str, medico_id: int, paciente_id: Optional[int]) -> list[ColumnElement[bool]]:
    condicoes = [Consultation.medico_id == medico_id, Consultation.busca_tsv.op("@@")(_consulta_da_busca(termo))]
    if paciente_id is not None:
        condicoes.append(Consultation.paciente_id == paciente_id)
    return condicoes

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

    def search(self, termo: str, medico_id: int, paciente_id: Optional[int], limit: int, offset: int) -> list[Row]:
        consulta = _consulta_da_busca(termo)
        pagina = (
            select(Consultation.id, func.ts_rank(Consultation.busca_tsv, consulta).label("relevancia"))
            .where(*_condicoes_da_busca(termo, medico_id, paciente_id))
            .order_by(literal_column("relevancia").desc(), Consultation.data.desc(), Consultation.id.desc())
            .limit(limit)
            .offset(offset)
            .subquery()
        )
        # sem colchetes no texto de origem, os únicos [[ ]] do trecho são os marcadores
        texto_do_trecho = func.translate(
            func.concat_ws("\n", Consultation.titulo, Consultation.clinica_origem, literal_column(LAUDO_INDEXADO)),
            "[]",
            "",
        )
        # o ts_headline é caro em laudo grande: só roda nas linhas da página, depois do subselect
        return list(
            self.db.execute(
                select(
                    Consultation.id.label("consultation_id"),
                    Consultation.paciente_id,
                    Patient.name.label("paciente_nome"),
                    Consultation.data,
                    Consultation.origem,
                    Consultation.clinica_origem,
                    func.ts_headline(CONFIGURACAO, texto_do_trecho, consulta, OPCOES_DO_TRECHO).label("trecho"),
                )
                .join(pagina, pagina.c.id == Consultation.id)
                .join(Patient, Patient.id == Consultation.paciente_id)
                .order_by(pagina.c.relevancia.desc(), Consultation.data.desc(), Consultation.id.desc())
            ).all()
        )

    def count_search(self, termo: str, medico_id: int, paciente_id: Optional[int]) -> int:
        return self.db.execute(
            select(func.count()).select_from(Consultation).where(*_condicoes_da_busca(termo, medico_id, paciente_id))
        ).scalar_one()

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
