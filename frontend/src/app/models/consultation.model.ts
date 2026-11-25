import { CausaDoErro, OrigemConsulta, StatusConsulta } from './enums';

export type SecaoDoLaudo = 'identificacao' | 'queixa_principal' | 'historia' | 'conduta';

export interface VerificacaoLaudo {
  apoiado: boolean;
  secoes_sem_apoio: SecaoDoLaudo[];
  numeros_sem_apoio: string[];
}

export interface Consultation {
  id?: number;
  paciente_id: number;
  medico_id: number;
  data: string;
  audio_path?: string;
  transcricao?: string;
  laudo?: string | null;
  status: StatusConsulta;
  erro_detalhe?: CausaDoErro | null;
  origem: OrigemConsulta;
  titulo?: string | null;
  laudo_a_mao?: boolean;
  clinica_origem?: string | null;
  medico_externo?: string | null;
  data_documento?: string | null;
  tem_arquivo?: boolean;
  nome_original?: string | null;
  readonly verificacao_laudo?: VerificacaoLaudo | null;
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
  arquivo: File;
}

export const TITULO_NEUTRO = 'Laudo Médico';

export function ehImportado(consulta: Pick<Consultation, 'origem'>): boolean {
  return consulta.origem === 'importado';
}

export const ROTULO_SECAO_DO_LAUDO: Record<SecaoDoLaudo, string> = {
  identificacao: 'Identificação',
  queixa_principal: 'Queixa principal',
  historia: 'História',
  conduta: 'Conduta'
};

// O detalhe do aviso: "Conduta; número 500". Seção que o front ainda não conhece aparece pelo nome que veio.
export function detalheDaVerificacao(verificacao: VerificacaoLaudo): string {
  const partes: string[] = [];
  const secoes = verificacao.secoes_sem_apoio ?? [];
  const numeros = verificacao.numeros_sem_apoio ?? [];
  if (secoes.length > 0) {
    partes.push(secoes.map(secao => ROTULO_SECAO_DO_LAUDO[secao] ?? secao).join(', '));
  }
  if (numeros.length > 0) {
    partes.push(`${numeros.length === 1 ? 'número' : 'números'} ${numeros.join(', ')}`);
  }
  return partes.join('; ');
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
