import { Especialidade, Papel } from './enums';

export interface UsuarioSessao {
  id: number;
  name: string;
  email: string;
  role: Papel;
  specialty: Especialidade | null;
  patient_id: number | null;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  usuario: UsuarioSessao;
}
