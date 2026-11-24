export interface EspecialidadeCadastrada {
  code: string;
  name: string;
  is_active: boolean;
  medicos_ativos: number;
  medicos: number;
}

export interface NomeDaEspecialidade {
  name: string;
}

export const NOME_MINIMO = 2;
export const NOME_MAXIMO = 60;
