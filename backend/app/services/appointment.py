from datetime import datetime
from app.exceptions import BusinessRuleError, ForbiddenError, InvalidDataError
from app.models.enums import QUEM_PODE, TRANSICOES_VALIDAS, Papel, StatusAgendamento

MENSAGEM_TRANSICAO_INVALIDA = "Essa mudança de status não é permitida."
MENSAGEM_FALTA_ANTES_DO_FIM = "A falta só pode ser marcada depois do fim do horário."
MENSAGEM_CANCELAMENTO_DEPOIS_DO_INICIO = "O agendamento já começou e não pode mais ser cancelado."

def validar_transicao(
    atual: StatusAgendamento,
    novo: StatusAgendamento,
    papel: Papel,
    inicio: datetime,
    fim: datetime,
    agora: datetime,
) -> None:
    if novo not in TRANSICOES_VALIDAS[atual]:
        raise BusinessRuleError(MENSAGEM_TRANSICAO_INVALIDA)
    if papel not in QUEM_PODE[(atual, novo)]:
        raise ForbiddenError()
    if novo is StatusAgendamento.FALTOU and fim >= agora:
        raise InvalidDataError(MENSAGEM_FALTA_ANTES_DO_FIM)
    if novo is StatusAgendamento.CANCELADO and papel is Papel.PACIENTE and inicio <= agora:
        raise BusinessRuleError(MENSAGEM_CANCELAMENTO_DEPOIS_DO_INICIO)
