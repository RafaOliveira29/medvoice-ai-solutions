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

export const ROTULO_ORIGEM_AGENDAMENTO: Record<OrigemAgendamento, string> = {
  paciente: 'Agendado pelo paciente',
  recepcao: 'Agendado pela recepção'
};
