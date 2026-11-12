from enum import Enum

class Papel(str, Enum):
    MEDICO = "medico"
    RECEPCIONISTA = "recepcionista"
    PACIENTE = "paciente"
    ADMINISTRADOR = "administrador"

class Especialidade(str, Enum):
    CLINICA_GERAL = "clinica_geral"
    CARDIOLOGIA = "cardiologia"
    DERMATOLOGIA = "dermatologia"
    GINECOLOGIA = "ginecologia"
    NEUROLOGIA = "neurologia"
    ORTOPEDIA = "ortopedia"
    PEDIATRIA = "pediatria"
    PSIQUIATRIA = "psiquiatria"

class TipoToken(str, Enum):
    PRIMEIRO_ACESSO = "primeiro_acesso"
    RESET_SENHA = "reset_senha"

class StatusEnvio(str, Enum):
    ENVIADO = "enviado"
    FALHOU = "falhou"
    CONSOLE = "console"

class EscopoJwt(str, Enum):
    FULL = "full"
    ONBOARDING = "onboarding"

class StatusConsulta(str, Enum):
    PENDENTE = "pendente"
    PROCESSANDO = "processando"
    FINALIZADA = "finalizada"
    ERRO_PROCESSAMENTO = "erro_processamento"

class OrigemConsulta(str, Enum):
    IA_LOCAL = "ia_local"
    IMPORTADO = "importado"

class OrigemResultado(str, Enum):
    MEDICO = "medico"
    PACIENTE = "paciente"

class StatusAgendamento(str, Enum):
    AGENDADO = "agendado"
    CONFIRMADO = "confirmado"
    REALIZADO = "realizado"
    CANCELADO = "cancelado"
    FALTOU = "faltou"

class OrigemAgendamento(str, Enum):
    PACIENTE = "paciente"
    RECEPCAO = "recepcao"

class CausaErroProcessamento(str, Enum):
    AUDIO_ILEGIVEL = "audio_ilegivel"
    TRANSCRICAO = "transcricao"
    LAUDO_TEMPO_ESGOTADO = "laudo_tempo_esgotado"
    LAUDO_COTA = "laudo_cota"
    LAUDO = "laudo"
    BANCO = "banco"
    INTERROMPIDO = "interrompido"

# confirmado é o check-in na recepção; realizado só nasce da consulta gravada pelo médico; confirmado → faltou não existe
QUEM_PODE: dict[tuple[StatusAgendamento, StatusAgendamento], frozenset[Papel]] = {
    (StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO): frozenset({Papel.RECEPCIONISTA}),
    (StatusAgendamento.AGENDADO, StatusAgendamento.CANCELADO): frozenset({Papel.RECEPCIONISTA, Papel.PACIENTE}),
    (StatusAgendamento.CONFIRMADO, StatusAgendamento.CANCELADO): frozenset({Papel.RECEPCIONISTA}),
    (StatusAgendamento.AGENDADO, StatusAgendamento.FALTOU): frozenset({Papel.RECEPCIONISTA}),
    (StatusAgendamento.AGENDADO, StatusAgendamento.REALIZADO): frozenset({Papel.MEDICO}),
    (StatusAgendamento.CONFIRMADO, StatusAgendamento.REALIZADO): frozenset({Papel.MEDICO}),
}

TRANSICOES_VALIDAS: dict[StatusAgendamento, frozenset[StatusAgendamento]] = {
    status: frozenset(novo for atual, novo in QUEM_PODE if atual is status) for status in StatusAgendamento
}
