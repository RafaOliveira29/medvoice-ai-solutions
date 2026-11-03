import { CausaDoErro, OrigemConsulta, StatusConsulta } from './enums';

export interface Consultation {
  id?: number;
  paciente_id: number;
  medico_id: number;
  data: string;
  audio_path?: string;
  transcricao?: string;
  laudo?: string;
  status: StatusConsulta;
  erro_detalhe?: CausaDoErro | null;
  origem?: OrigemConsulta;
  titulo?: string | null;
  clinica_origem?: string | null;
  medico_externo?: string | null;
  data_documento?: string | null;
}

export interface NovaConsulta {
  paciente_id: number;
  appointment_id?: number;
}

export interface NovoLaudoImportado {
  titulo: string;
  clinica_origem: string;
  medico_externo?: string;
  data_documento: string;
  laudo: string;
}

export function ehImportado(consulta: Pick<Consultation, 'origem'>): boolean {
  return consulta.origem === 'importado';
}

export const ROTULO_STATUS_CONSULTA: Record<StatusConsulta, string> = {
  pendente: 'Pendente',
  processando: 'Em processamento',
  finalizada: 'Finalizada',
  erro_processamento: 'Falha no processamento'
};

export const TEXTO_DA_CAUSA_DO_ERRO: Record<CausaDoErro, string> = {
  audio_ilegivel: 'O áudio não pôde ser lido. Grave novamente.',
  transcricao: 'A transcrição falhou.',
  laudo_tempo_esgotado: 'O Gemini não respondeu a tempo.',
  laudo_cota: 'Cota do Gemini esgotada. Tente mais tarde.',
  laudo: 'A geração do laudo falhou.',
  banco: 'Falha ao gravar o resultado.',
  interrompido: 'O processamento foi interrompido.'
};

export const CAUSA_NAO_REGISTRADA = 'Causa não registrada';

// Falhas anteriores ao registro da causa chegam como null; uma causa nova do servidor que o front ainda não conhece cai aqui também.
export function textoDaCausaDoErro(causa: CausaDoErro | null | undefined): string {
  return (causa && TEXTO_DA_CAUSA_DO_ERRO[causa]) || CAUSA_NAO_REGISTRADA;
}
