from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo
from app.utils.datetime import combinar

# o mesmo predicado do índice único parcial dos agendamentos: só estes dois ocupam o horário
STATUS_QUE_OCUPAM_O_HORARIO: frozenset[str] = frozenset({"agendado", "confirmado"})

@dataclass(frozen=True)
class Janela:
    dia_semana: int
    hora_inicio: time
    hora_fim: time

@dataclass(frozen=True)
class Ocupacao:
    inicio: datetime
    status: str

@dataclass(frozen=True)
class Slot:
    inicio: datetime
    fim: datetime

def gerar_slots_livres(
    janelas: Sequence[Janela],
    duracao_min: int,
    data: date,
    ocupados: Iterable[Ocupacao],
    agora: datetime,
    antecedencia_min: int,
    fuso: ZoneInfo,
) -> list[Slot]:
    if duracao_min <= 0:
        raise ValueError("A duração da consulta precisa ser maior que zero.")
    duracao = timedelta(minutes=duracao_min)
    primeiro_inicio_possivel = agora + timedelta(minutes=antecedencia_min)
    inicios_ocupados = {
        ocupacao.inicio.astimezone(timezone.utc)
        for ocupacao in ocupados
        if ocupacao.status in STATUS_QUE_OCUPAM_O_HORARIO
    }
    return [
        slot
        for slot in _grade_do_dia(janelas, duracao, data, fuso)
        if slot.inicio >= primeiro_inicio_possivel and slot.inicio.astimezone(timezone.utc) not in inicios_ocupados
    ]

def _grade_do_dia(janelas: Sequence[Janela], duracao: timedelta, data: date, fuso: ZoneInfo) -> list[Slot]:
    grade: list[Slot] = []
    do_dia = sorted(
        (janela for janela in janelas if janela.dia_semana == data.weekday()), key=lambda janela: janela.hora_inicio
    )
    for janela in do_dia:
        cursor = combinar(data, janela.hora_inicio, fuso)
        limite = combinar(data, janela.hora_fim, fuso)
        # <= e não <: o slot inteiro precisa caber na janela; numa sobra menor que a duração, ele não nasce
        while cursor + duracao <= limite:
            grade.append(Slot(inicio=cursor, fim=cursor + duracao))
            cursor += duracao
    return grade
