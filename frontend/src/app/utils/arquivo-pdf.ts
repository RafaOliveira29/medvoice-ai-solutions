import { HttpErrorResponse } from '@angular/common/http';
import { EnvioDeResultado } from '../models/exam.model';
import { NovoLaudoImportado } from '../models/consultation.model';

export const TAMANHO_MAXIMO_PDF = 10 * 1024 * 1024;

export const MENSAGEM_NAO_E_PDF = 'Escolha um arquivo PDF.';
export const MENSAGEM_PDF_GRANDE = 'O PDF passa de 10 MB. Escolha um arquivo menor.';

// O servidor confere os bytes de verdade; aqui só evita enviar 10 MB para ouvir que não é PDF.
export function validarArquivoPdf(arquivo: File): string | null {
  const pareceSerPdf = arquivo.type === 'application/pdf' || arquivo.name.toLowerCase().endsWith('.pdf');
  if (!pareceSerPdf) return MENSAGEM_NAO_E_PDF;
  if (arquivo.size > TAMANHO_MAXIMO_PDF) return MENSAGEM_PDF_GRANDE;
  return null;
}

export function formularioDoResultado(envio: EnvioDeResultado): FormData {
  const formulario = new FormData();
  formulario.append('file', envio.arquivo, envio.arquivo.name);
  const titulo = envio.titulo?.trim();
  if (titulo) formulario.append('titulo', titulo);
  if (envio.examRequestItemId != null) formulario.append('exam_request_item_id', String(envio.examRequestItemId));
  return formulario;
}

export function formularioDoLaudoImportado(laudo: NovoLaudoImportado): FormData {
  const formulario = new FormData();
  formulario.append('file', laudo.arquivo, laudo.arquivo.name);
  formulario.append('titulo', laudo.titulo);
  formulario.append('clinica_origem', laudo.clinica_origem);
  if (laudo.medico_externo) formulario.append('medico_externo', laudo.medico_externo);
  formulario.append('data_documento', laudo.data_documento);
  return formulario;
}

export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

export function mensagemDoEnvio(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    if (err.status === 413) return detalheDoErro(err) ?? MENSAGEM_PDF_GRANDE;
    if (err.status === 400) return detalheDoErro(err) ?? MENSAGEM_NAO_E_PDF;
  }
  return 'Não foi possível enviar o PDF agora. Tente novamente.';
}

export function detalheDoErro(err: HttpErrorResponse): string | null {
  const corpo: unknown = err.error;
  if (typeof corpo === 'object' && corpo !== null && 'detail' in corpo && typeof corpo.detail === 'string') {
    return corpo.detail;
  }
  return null;
}

export function mensagemDeAbrir(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    if (err.status === 404) return 'O PDF deste resultado não foi encontrado.';
  }
  return 'Não foi possível abrir o PDF agora. Tente novamente.';
}
