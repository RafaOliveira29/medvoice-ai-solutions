import { Papel, StatusAgendamento, StatusConsulta } from './enums';
import { ResultadoDoEnvio } from './access-link.model';

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: Papel;
  specialty: string | null;
  specialty_nome: string | null;
  crm: string | null;
  duracao_consulta_min: number | null;
  is_active: boolean;
  tem_senha: boolean;
  sem_horario: boolean;
  created_at: string;
}

export interface JanelaDeAtendimento {
  dia_semana: number;
  hora_inicio: string;
  hora_fim: string;
}

export interface HorariosDoMedico {
  duracao_consulta_min: number;
  janelas: JanelaDeAtendimento[];
}

export const DIAS_DA_SEMANA: readonly string[] = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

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
  specialty?: string;
  crm?: string;
  duracao_consulta_min?: number;
}

export interface AlteracaoDeConta {
  name: string;
  email: string;
  specialty?: string;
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
