from collections.abc import Collection
from datetime import datetime
from typing import Optional
from sqlalchemy import ColumnElement, exists, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from app.models.appointment import Appointment
from app.models.enums import StatusAgendamento

class AppointmentRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_by_id(self, appointment_id: int) -> Optional[Appointment]:
        return (
            self.db.query(Appointment)
            .options(joinedload(Appointment.medico), joinedload(Appointment.paciente))
            .filter(Appointment.id == appointment_id)
            .first()
        )

    def listar(
        self,
        inicio: Optional[datetime] = None,
        fim: Optional[datetime] = None,
        medico_id: Optional[int] = None,
        paciente_id: Optional[int] = None,
        status: Collection[StatusAgendamento] = (),
        mais_recentes_primeiro: bool = False,
        limit: Optional[int] = None,
        offset: int = 0,
    ) -> list[Appointment]:
        consulta = self.db.query(Appointment).options(joinedload(Appointment.medico), joinedload(Appointment.paciente))
        consulta = consulta.filter(*self._criterios(inicio, fim, medico_id, paciente_id, status))
        if mais_recentes_primeiro:
            consulta = consulta.order_by(Appointment.inicio.desc(), Appointment.id.desc())
        else:
            consulta = consulta.order_by(Appointment.inicio, Appointment.id)
        consulta = consulta.offset(offset)
        if limit is not None:
            consulta = consulta.limit(limit)
        return consulta.all()

    # os mesmos critérios da lista: o contador mostra exatamente o que a agenda filtrada vai listar
    def contar_por_situacao(
        self, medico_id: Optional[int] = None, paciente_id: Optional[int] = None
    ) -> dict[StatusAgendamento, int]:
        linhas = self.db.execute(
            select(Appointment.status, func.count())
            .where(*self._criterios(None, None, medico_id, paciente_id, ()))
            .group_by(Appointment.status)
        ).all()
        return {situacao: total for situacao, total in linhas}

    # só início e status: quem pede horários livres não é da equipe, e o paciente do agendamento nem sai do banco
    def ocupacoes_do_medico(
        self, medico_id: int, inicio: datetime, fim: datetime
    ) -> list[tuple[datetime, StatusAgendamento]]:
        linhas = self.db.execute(
            select(Appointment.inicio, Appointment.status).where(
                Appointment.medico_id == medico_id, Appointment.inicio >= inicio, Appointment.inicio < fim
            )
        ).all()
        return [(linha.inicio, linha.status) for linha in linhas]

    def existe_ativo_do_medico(self, medico_id: int, inicio: datetime, status_ativos: Collection[str]) -> bool:
        return self._existe_ativo(Appointment.medico_id == medico_id, inicio, status_ativos)

    def existe_ativo_do_paciente(self, paciente_id: int, inicio: datetime, status_ativos: Collection[str]) -> bool:
        return self._existe_ativo(Appointment.paciente_id == paciente_id, inicio, status_ativos)

    # a linha travada serializa duas mudanças de status do mesmo agendamento: a segunda já lê o status novo
    def get_para_atualizar(self, appointment_id: int) -> Optional[Appointment]:
        return self.db.query(Appointment).filter(Appointment.id == appointment_id).with_for_update().first()

    def atualizar(self, appointment: Appointment, dados: dict[str, object]) -> Appointment:
        for campo, valor in dados.items():
            setattr(appointment, campo, valor)
        self._commit()
        self.db.refresh(appointment)
        return appointment

    def criar(self, appointment: Appointment) -> Appointment:
        self.db.add(appointment)
        self._commit()
        self.db.refresh(appointment)
        return appointment

    @staticmethod
    def _criterios(
        inicio: Optional[datetime],
        fim: Optional[datetime],
        medico_id: Optional[int],
        paciente_id: Optional[int],
        status: Collection[StatusAgendamento],
    ) -> list[ColumnElement[bool]]:
        criterios: list[ColumnElement[bool]] = []
        if inicio is not None:
            criterios.append(Appointment.inicio >= inicio)
        if fim is not None:
            criterios.append(Appointment.inicio < fim)
        if medico_id is not None:
            criterios.append(Appointment.medico_id == medico_id)
        if paciente_id is not None:
            criterios.append(Appointment.paciente_id == paciente_id)
        if status:
            criterios.append(Appointment.status.in_(list(status)))
        return criterios

    def _existe_ativo(
        self, criterio: ColumnElement[bool], inicio: datetime, status_ativos: Collection[str]
    ) -> bool:
        return self.db.scalar(
            select(
                exists().where(criterio, Appointment.inicio == inicio, Appointment.status.in_(list(status_ativos)))
            )
        )

    def _commit(self) -> None:
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            raise
