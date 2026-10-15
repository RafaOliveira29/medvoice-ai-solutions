import { Consultation } from './consultation.model';

export interface Prescription {
  id?: number;
  paciente_id: number;
  medico_id: number;
  data?: string;
  titulo: string;
  conteudo: string;
  consultas?: Consultation[];
}
