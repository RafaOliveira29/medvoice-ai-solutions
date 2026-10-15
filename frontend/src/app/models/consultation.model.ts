import { StatusConsulta } from './enums';

export interface Consultation {
  id?: number;
  paciente_id: number;
  medico_id: number;
  data: string;
  audio_path?: string;
  transcricao?: string;
  laudo?: string;
  status: StatusConsulta;
}

export const ROTULO_STATUS_CONSULTA: Record<StatusConsulta, string> = {
  pendente: 'Pendente',
  processando: 'Em processamento',
  finalizada: 'Finalizada',
  erro_processamento: 'Falha no processamento'
};
