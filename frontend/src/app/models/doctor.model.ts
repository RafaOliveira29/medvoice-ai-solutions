import { Especialidade } from './enums';

export interface Medico {
  id: number;
  name: string;
  specialty: Especialidade;
}

export interface HorarioLivre {
  inicio: string;
  fim: string;
}

export const ROTULO_ESPECIALIDADE: Record<Especialidade, string> = {
  clinica_geral: 'Clínica geral',
  cardiologia: 'Cardiologia',
  dermatologia: 'Dermatologia',
  ginecologia: 'Ginecologia',
  neurologia: 'Neurologia',
  ortopedia: 'Ortopedia',
  pediatria: 'Pediatria',
  psiquiatria: 'Psiquiatria'
};
