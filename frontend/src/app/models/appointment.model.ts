import { Especialidade, OrigemAgendamento, StatusAgendamento } from './enums';

export interface Appointment {
  id: number;
  inicio: string;
  fim: string;
  status: StatusAgendamento;
  origem: OrigemAgendamento;
  medico_id: number;
  medico_nome: string;
  medico_especialidade: Especialidade | null;
  medico_especialidade_nome: string | null;
  paciente_id: number;
  paciente_nome: string | null;
  consultation_id: number | null;
}

export type StatusPorAcao = Extract<StatusAgendamento, 'confirmado' | 'cancelado' | 'faltou'>;

export const ROTULO_STATUS_AGENDAMENTO: Record<StatusAgendamento, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  realizado: 'Realizado',
  cancelado: 'Cancelado',
  faltou: 'Faltou'
};

// Cancelado e falta não ocupam o médico: a contagem de qualquer visão da agenda soma só o que ocupa ou aconteceu.
export const CONTAM_NA_AGENDA: readonly StatusAgendamento[] = ['agendado', 'confirmado', 'realizado'];

export type ResumoDaAgenda = Record<StatusAgendamento, number>;

export interface ContadorDoResumo {
  status: StatusAgendamento;
  rotulo: string;
  singular: string;
  plural: string;
}

export const ORDEM_DO_RESUMO: readonly ContadorDoResumo[] = [
  { status: 'realizado', rotulo: 'Realizadas', singular: 'consulta realizada', plural: 'consultas realizadas' },
  { status: 'faltou', rotulo: 'Faltantes', singular: 'falta', plural: 'faltas' },
  { status: 'agendado', rotulo: 'Agendadas', singular: 'consulta agendada', plural: 'consultas agendadas' },
  { status: 'confirmado', rotulo: 'Confirmadas', singular: 'consulta confirmada', plural: 'consultas confirmadas' },
  { status: 'cancelado', rotulo: 'Canceladas', singular: 'consulta cancelada', plural: 'consultas canceladas' }
];

export function quantosAgendamentos(quantidade: number): string {
  return quantidade === 1 ? '1 agendamento' : `${quantidade} agendamentos`;
}

export const ICONE_STATUS_AGENDAMENTO: Record<StatusAgendamento, string> = {
  agendado: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  confirmado: 'M5 13l4 4L19 7',
  realizado: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
  cancelado: 'M6 18L18 6M6 6l12 12',
  faltou: 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z'
};

export const ROTULO_ORIGEM_AGENDAMENTO: Record<OrigemAgendamento, string> = {
  paciente: 'Agendado pelo paciente',
  recepcao: 'Agendado pela recepção'
};

// Depois do fim o caso é falta e agendamento novo: o servidor recusa, então a tela nem oferece.
export function podeReagendar(agendamento: Appointment, agora: Date): boolean {
  return ['agendado', 'confirmado'].includes(agendamento.status) && agora.getTime() < new Date(agendamento.fim).getTime();
}
