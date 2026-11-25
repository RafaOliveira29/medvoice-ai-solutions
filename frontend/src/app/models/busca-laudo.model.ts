import { OrigemConsulta } from './enums';

export interface ResultadoDaBusca {
  consultation_id: number;
  paciente_id: number;
  paciente_nome: string;
  data: string;
  origem: OrigemConsulta;
  titulo: string | null;
  laudo_a_mao?: boolean;
  clinica_origem: string | null;
  trecho: string;
}

export interface RespostaDaBusca {
  total: number;
  resultados: ResultadoDaBusca[];
}

export type AlvoDaBusca = 'laudos' | 'exames';

export interface ResultadoDeExameDaBusca {
  exam_result_id: number;
  paciente_id: number;
  paciente_nome: string;
  data: string;
  titulo: string | null;
  exame_descricao: string | null;
  enviado_pelo_paciente: boolean;
  trecho: string;
}

export interface RespostaDaBuscaDeExames {
  total: number;
  resultados: ResultadoDeExameDaBusca[];
}
