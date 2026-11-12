export const PAPEIS = ['medico', 'recepcionista', 'paciente', 'administrador'] as const;

export type Papel = (typeof PAPEIS)[number];

export type Especialidade =
  | 'clinica_geral'
  | 'cardiologia'
  | 'dermatologia'
  | 'ginecologia'
  | 'neurologia'
  | 'ortopedia'
  | 'pediatria'
  | 'psiquiatria';

export const STATUS_CONSULTA = ['pendente', 'processando', 'finalizada', 'erro_processamento'] as const;

export type StatusConsulta = (typeof STATUS_CONSULTA)[number];

export const CAUSAS_DO_ERRO = ['audio_ilegivel', 'transcricao', 'laudo_tempo_esgotado', 'laudo_cota', 'laudo', 'banco', 'interrompido'] as const;

export type CausaDoErro = (typeof CAUSAS_DO_ERRO)[number];

export const ORIGENS_CONSULTA = ['ia_local', 'importado'] as const;

export type OrigemConsulta = (typeof ORIGENS_CONSULTA)[number];

export const STATUS_AGENDAMENTO = ['agendado', 'confirmado', 'realizado', 'cancelado', 'faltou'] as const;

export type StatusAgendamento = (typeof STATUS_AGENDAMENTO)[number];

export const ORIGENS_AGENDAMENTO = ['paciente', 'recepcao'] as const;

export type OrigemAgendamento = (typeof ORIGENS_AGENDAMENTO)[number];
