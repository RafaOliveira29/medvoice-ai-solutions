export interface ExamRequestItem {
  id: number;
  descricao: string;
}

export interface ExamRequest {
  id: number;
  paciente_id: number;
  medico_id: number;
  medico_nome: string;
  medico_crm: string | null;
  consultation_id: number | null;
  data: string;
  indicacao_clinica: string | null;
  exames: ExamRequestItem[];
}

export interface ExamResult {
  id: number;
  paciente_id: number;
  exam_request_item_id: number | null;
  exame_descricao: string | null;
  titulo: string | null;
  nome_original: string;
  tamanho_bytes: number;
  enviado_pelo_paciente: boolean;
  enviado_por_nome: string;
  enviado_por_mim: boolean;
  data: string;
  tem_texto: boolean;
}

export interface EnvioDeResultado {
  arquivo: File;
  titulo?: string | null;
  examRequestItemId?: number | null;
}
