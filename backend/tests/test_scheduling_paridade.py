import re
from app.models.appointment import Appointment
from app.models.enums import StatusAgendamento
from app.services.scheduling import STATUS_QUE_OCUPAM_O_HORARIO

def status_do_indice_do_horario_ativo() -> set[str]:
    indice = next(
        indice for indice in Appointment.__table__.indexes if indice.name == "uq_appointments_medico_id_inicio_ativo"
    )
    predicado = str(indice.dialect_options["postgresql"]["where"])
    return set(re.findall(r"'([a-z_]+)'", predicado))

def test_os_status_que_ocupam_sao_os_do_indice_unico_parcial() -> None:
    assert status_do_indice_do_horario_ativo() == set(STATUS_QUE_OCUPAM_O_HORARIO)

def test_os_status_que_ocupam_sao_do_vocabulario_do_agendamento() -> None:
    assert STATUS_QUE_OCUPAM_O_HORARIO <= {status.value for status in StatusAgendamento}
    assert StatusAgendamento.CONFIRMADO in STATUS_QUE_OCUPAM_O_HORARIO
