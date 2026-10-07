export const PAPEIS = ['medico', 'recepcionista', 'paciente'] as const;

export type Papel = (typeof PAPEIS)[number];

export type Especialidade =
  | 'clinica_geral'
  | 'cardiologia'
  | 'dermatologia'
  | 'ginecologia'
  | 'neurologia'
  | 'ortopedia'
  | 'pediatria'
  | 'psiquiatria';
