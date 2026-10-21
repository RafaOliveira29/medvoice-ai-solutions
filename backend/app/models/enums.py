from enum import Enum

class Papel(str, Enum):
    MEDICO = "medico"
    RECEPCIONISTA = "recepcionista"
    PACIENTE = "paciente"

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
