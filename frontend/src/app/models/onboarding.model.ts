import { Patient } from './patient.model';

export interface PrimeiroAcesso {
  nome: string;
  email_mascarado: string;
  expira_em: string;
}

export interface OnboardingResponse {
  access_token: string;
  token_type: string;
}

export type CadastroDoPaciente = Pick<Patient, 'age' | 'gender' | 'phone' | 'observations'>;
