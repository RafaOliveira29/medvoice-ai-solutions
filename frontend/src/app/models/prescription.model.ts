import { Consultation } from './consultation.model';

export const ITENS_MAXIMOS_DA_RECEITA = 30;

export interface ItemDaReceita {
  id?: number;
  medicamento: string;
  posologia: string;
}

export interface Prescription {
  id?: number;
  paciente_id: number;
  medico_id: number;
  medico_nome: string;
  medico_crm: string | null;
  data?: string;
  titulo: string;
  conteudo: string | null;
  itens?: ItemDaReceita[];
  consultas?: Consultation[];
}

export interface DadosDaReceita {
  titulo: string;
  conteudo: string | null;
  itens: ItemDaReceita[];
  consultation_ids: number[];
}
