from typing import Any, Iterable, Optional
from sqlalchemy import ColumnElement, Row, exists, func, literal_column, or_, select
from sqlalchemy.orm import Session, joinedload
from app.models.consultation import Consultation
from app.models.enums import OrigemResultado
from app.models.exam_request import ExamRequest, ExamRequestItem
from app.models.exam_result import TEXTO_MAXIMO, ExamResult
from app.models.patient import Patient
from app.repositories.busca import CONFIGURACAO, OPCOES_DO_TRECHO, com_nome_do_paciente, consulta_da_busca, texto_do_trecho

def _documento_da_busca() -> ColumnElement[Any]:
    return com_nome_do_paciente(ExamResult.busca_tsv)

# o médico busca nos pacientes que atende (consulta ou pedido dele); o PDF sem texto não tem o que achar
def _condicoes_da_busca(termo: str, medico_id: int, paciente_id: Optional[int]) -> list[ColumnElement[bool]]:
    condicoes = [
        ExamResult.texto.isnot(None),
        or_(
            exists().where(Consultation.paciente_id == ExamResult.paciente_id, Consultation.medico_id == medico_id),
            exists().where(ExamRequest.paciente_id == ExamResult.paciente_id, ExamRequest.medico_id == medico_id),
        ),
        _documento_da_busca().op("@@")(consulta_da_busca(termo)),
    ]
    if paciente_id is not None:
        condicoes.append(ExamResult.paciente_id == paciente_id)
    return condicoes

class ExamResultRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_by_id(self, exam_result_id: int) -> Optional[ExamResult]:
        return self.db.scalars(
            select(ExamResult)
            .where(ExamResult.id == exam_result_id)
            .options(joinedload(ExamResult.enviado_por), joinedload(ExamResult.exame))
        ).first()

    def get_by_paciente_id(self, paciente_id: int) -> list[ExamResult]:
        return list(
            self.db.scalars(
                select(ExamResult)
                .where(ExamResult.paciente_id == paciente_id)
                .options(joinedload(ExamResult.enviado_por), joinedload(ExamResult.exame))
                .order_by(ExamResult.created_at.desc(), ExamResult.id.desc())
            )
        )

    def get_exame(self, exam_request_item_id: int) -> Optional[ExamRequestItem]:
        return self.db.scalars(
            select(ExamRequestItem)
            .where(ExamRequestItem.id == exam_request_item_id)
            .options(joinedload(ExamRequestItem.pedido))
        ).first()

    def existe_para_exames(self, exam_request_item_ids: Iterable[int]) -> bool:
        ids = list(exam_request_item_ids)
        if not ids:
            return False
        return self.db.execute(select(exists().where(ExamResult.exam_request_item_id.in_(ids)))).scalar_one()

    def existe_para_pedido(self, exam_request_id: int) -> bool:
        return self.db.execute(
            select(
                exists()
                .where(ExamResult.exam_request_item_id == ExamRequestItem.id)
                .where(ExamRequestItem.exam_request_id == exam_request_id)
            )
        ).scalar_one()

    def search(self, termo: str, medico_id: int, paciente_id: Optional[int], limit: int, offset: int) -> list[Row]:
        consulta = consulta_da_busca(termo)
        pagina = (
            select(ExamResult.id, func.ts_rank(_documento_da_busca(), consulta).label("relevancia"))
            .join(Patient, Patient.id == ExamResult.paciente_id)
            .where(*_condicoes_da_busca(termo, medico_id, paciente_id))
            .order_by(literal_column("relevancia").desc(), ExamResult.created_at.desc(), ExamResult.id.desc())
            .limit(limit)
            .offset(offset)
            .subquery()
        )
        trecho = texto_do_trecho(ExamResult.titulo, func.left(ExamResult.texto, TEXTO_MAXIMO))
        # o ts_headline é caro em PDF grande: só roda nas linhas da página, depois do subselect
        return list(
            self.db.execute(
                select(
                    ExamResult.id.label("exam_result_id"),
                    ExamResult.paciente_id,
                    Patient.name.label("paciente_nome"),
                    ExamResult.created_at.label("data"),
                    ExamResult.titulo,
                    ExamRequestItem.descricao.label("exame_descricao"),
                    (ExamResult.origem == OrigemResultado.PACIENTE).label("enviado_pelo_paciente"),
                    func.ts_headline(CONFIGURACAO, trecho, consulta, OPCOES_DO_TRECHO).label("trecho"),
                )
                .join(pagina, pagina.c.id == ExamResult.id)
                .join(Patient, Patient.id == ExamResult.paciente_id)
                .outerjoin(ExamRequestItem, ExamRequestItem.id == ExamResult.exam_request_item_id)
                .order_by(pagina.c.relevancia.desc(), ExamResult.created_at.desc(), ExamResult.id.desc())
            ).all()
        )

    def count_search(self, termo: str, medico_id: int, paciente_id: Optional[int]) -> int:
        return self.db.execute(
            select(func.count())
            .select_from(ExamResult)
            .join(Patient, Patient.id == ExamResult.paciente_id)
            .where(*_condicoes_da_busca(termo, medico_id, paciente_id))
        ).scalar_one()

    def create(self, exam_result: ExamResult) -> ExamResult:
        self.db.add(exam_result)
        self.db.commit()
        return self.get_by_id(exam_result.id)

    def delete(self, exam_result: ExamResult) -> None:
        self.db.delete(exam_result)
        self.db.commit()
