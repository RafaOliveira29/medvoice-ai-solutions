import { OrigemConsulta } from './enums';

export interface ResultadoDaBusca {
  consultation_id: number;
  paciente_id: number;
  paciente_nome: string;
  data: string;
  origem: OrigemConsulta;
  clinica_origem: string | null;
  trecho: string;
}

export interface RespostaDaBusca {
  total: number;
  resultados: ResultadoDaBusca[];
}
