import { Papel } from './enums';

export interface Perfil {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: Papel;
  specialty: string | null;
  specialty_nome: string | null;
  crm: string | null;
}

export interface AtualizacaoDoPerfil {
  name: string;
  email: string;
  phone: string | null;
  senha_atual?: string;
}
