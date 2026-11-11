from datetime import datetime, timedelta, timezone
from itertools import product
from typing import Optional
import pytest
from app.exceptions import BusinessRuleError, ForbiddenError, InvalidDataError
from app.models.enums import Especialidade, Papel, StatusAgendamento
from app.schemas.auth import CurrentUser
from app.services.appointment import validar_transicao
from app.services.policies import MENSAGEM_AGENDA_DE_OUTRO_MEDICO, medico_da_agenda

AGORA = datetime(2026, 11, 3, 15, 0, tzinfo=timezone.utc)
MEIA_HORA = timedelta(minutes=30)

# a tabela esperada é escrita aqui, à mão: se o enums.py mudar sozinho, este teste falha
PERMITIDAS: dict[tuple[str, str], set[Papel]] = {
    ("agendado", "confirmado"): {Papel.RECEPCIONISTA},
    ("agendado", "cancelado"): {Papel.RECEPCIONISTA, Papel.PACIENTE},
    ("confirmado", "cancelado"): {Papel.RECEPCIONISTA},
    ("agendado", "faltou"): {Papel.RECEPCIONISTA},
    ("agendado", "realizado"): {Papel.MEDICO},
    ("confirmado", "realizado"): {Papel.MEDICO},
}

def horario_que_nao_esbarra_nas_guardas(novo: StatusAgendamento) -> tuple[datetime, datetime]:
    if novo is StatusAgendamento.FALTOU:
        return AGORA - 4 * MEIA_HORA, AGORA - 3 * MEIA_HORA
    return AGORA + 4 * MEIA_HORA, AGORA + 5 * MEIA_HORA

@pytest.mark.parametrize(
    ("atual", "novo", "papel"), list(product(StatusAgendamento, StatusAgendamento, list(Papel)))
)
def test_cada_par_de_status_em_cada_papel_segue_a_tabela(
    atual: StatusAgendamento, novo: StatusAgendamento, papel: Papel
) -> None:
    inicio, fim = horario_que_nao_esbarra_nas_guardas(novo)
    permitidos = PERMITIDAS.get((atual.value, novo.value))

    if permitidos is None:
        with pytest.raises(BusinessRuleError):
            validar_transicao(atual, novo, papel, inicio, fim, AGORA)
    elif papel not in permitidos:
        with pytest.raises(ForbiddenError):
            validar_transicao(atual, novo, papel, inicio, fim, AGORA)
    else:
        validar_transicao(atual, novo, papel, inicio, fim, AGORA)

def test_os_casos_cobrem_os_25_pares_nos_4_papeis() -> None:
    assert len(list(product(StatusAgendamento, StatusAgendamento, list(Papel)))) == 100

@pytest.mark.parametrize("fim", [AGORA + MEIA_HORA, AGORA])
def test_falta_antes_do_fim_do_horario_e_recusada(fim: datetime) -> None:
    with pytest.raises(InvalidDataError):
        validar_transicao(
            StatusAgendamento.AGENDADO, StatusAgendamento.FALTOU, Papel.RECEPCIONISTA, fim - MEIA_HORA, fim, AGORA
        )

def test_falta_depois_do_fim_do_horario_e_aceita() -> None:
    inicio, fim = AGORA - 2 * MEIA_HORA, AGORA - MEIA_HORA

    validar_transicao(StatusAgendamento.AGENDADO, StatusAgendamento.FALTOU, Papel.RECEPCIONISTA, inicio, fim, AGORA)

@pytest.mark.parametrize("inicio", [AGORA, AGORA - MEIA_HORA])
def test_paciente_nao_cancela_o_que_ja_comecou(inicio: datetime) -> None:
    with pytest.raises(BusinessRuleError):
        validar_transicao(
            StatusAgendamento.AGENDADO, StatusAgendamento.CANCELADO, Papel.PACIENTE, inicio, inicio + MEIA_HORA, AGORA
        )

def test_recepcao_cancela_mesmo_depois_do_inicio() -> None:
    validar_transicao(
        StatusAgendamento.AGENDADO, StatusAgendamento.CANCELADO, Papel.RECEPCIONISTA, AGORA - MEIA_HORA, AGORA, AGORA
    )

def usuario(papel: Papel, user_id: int = 1) -> CurrentUser:
    medico = {"specialty": Especialidade.CLINICA_GERAL} if papel is Papel.MEDICO else {}
    return CurrentUser(id=user_id, name="Conta", email="conta@teste.com", role=papel, **medico)

@pytest.mark.parametrize("medico_id", [None, 7])
def test_recepcao_filtra_a_agenda_livremente(medico_id: Optional[int]) -> None:
    assert medico_da_agenda(usuario(Papel.RECEPCIONISTA), medico_id) == medico_id

@pytest.mark.parametrize("medico_id", [None, 1])
def test_medico_ve_a_propria_agenda(medico_id: Optional[int]) -> None:
    assert medico_da_agenda(usuario(Papel.MEDICO, user_id=1), medico_id) == 1

def test_medico_pedindo_a_agenda_de_outro_recebe_403() -> None:
    with pytest.raises(ForbiddenError, match=MENSAGEM_AGENDA_DE_OUTRO_MEDICO):
        medico_da_agenda(usuario(Papel.MEDICO, user_id=1), 2)

@pytest.mark.parametrize("papel", [Papel.PACIENTE, Papel.ADMINISTRADOR])
@pytest.mark.parametrize("medico_id", [None, 1])
def test_paciente_e_administrador_nao_leem_a_agenda_da_clinica(papel: Papel, medico_id: Optional[int]) -> None:
    with pytest.raises(ForbiddenError):
        medico_da_agenda(usuario(papel), medico_id)
