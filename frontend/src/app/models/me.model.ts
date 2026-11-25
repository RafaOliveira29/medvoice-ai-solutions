import { ExamRequestItem } from './exam.model';

export interface MeuCadastro {
  name: string | null;
  email: string | null;
  age: number | null;
  gender: string | null;
  phone: string | null;
  observations: string | null;
}

export type AtualizacaoDoCadastro = Partial<Pick<MeuCadastro, 'age' | 'gender' | 'phone' | 'observations'>>;

export interface MinhaConsulta {
  id: number;
  data: string | null;
  titulo: string | null;
  liberado_em: string;
  laudo: string | null;
  medico_nome: string;
}

export interface MeuPedidoDeExame {
  id: number;
  medico_nome: string;
  medico_crm: string | null;
  data: string;
  indicacao_clinica: string | null;
  exames: ExamRequestItem[];
}

export interface MeuResultadoDeExame {
  id: number;
  exam_request_item_id: number | null;
  exame_descricao: string | null;
  titulo: string | null;
  nome_original: string;
  tamanho_bytes: number;
  enviado_pelo_paciente: boolean;
  data: string;
  tem_texto: boolean;
}
