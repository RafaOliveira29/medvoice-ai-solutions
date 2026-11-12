import { Especialidade, Papel, StatusAgendamento, StatusConsulta } from './enums';
import { ResultadoDoEnvio } from './access-link.model';

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: Papel;
  specialty: Especialidade | null;
  crm: string | null;
  duracao_consulta_min: number | null;
  is_active: boolean;
  tem_senha: boolean;
  created_at: string;
}

export interface ContasDoPapel {
  role: Papel;
  ativas: number;
  inativas: number;
  sem_senha: number;
}

export interface Painel {
  contas: ContasDoPapel[];
  fichas_de_paciente: { total: number; com_acesso_ativo: number };
  consultas_por_status: Record<StatusConsulta, number>;
  agendamentos_de_hoje_por_status: Record<StatusAgendamento, number>;
  resultados_de_exame: number;
}

export interface LinkDeSenha {
  email_mascarado: string;
  expira_em: string;
  link: string | null;
  envio: ResultadoDoEnvio;
}

export type PapelDaEquipe = Extract<Papel, 'medico' | 'recepcionista'>;

export interface NovaConta {
  name: string;
  email: string;
  role: PapelDaEquipe;
  specialty?: Especialidade;
  crm?: string;
  duracao_consulta_min?: number;
}

export interface AlteracaoDeConta {
  name: string;
  email: string;
  specialty?: Especialidade;
  crm?: string;
  duracao_consulta_min?: number;
}

export interface FiltroDeContas {
  role: Papel | null;
  ativo: boolean | null;
}

export const ROTULO_PAPEL_PLURAL: Record<Papel, string> = {
  medico: 'Médicos',
  recepcionista: 'Recepção',
  paciente: 'Pacientes',
  administrador: 'Administradores'
};
