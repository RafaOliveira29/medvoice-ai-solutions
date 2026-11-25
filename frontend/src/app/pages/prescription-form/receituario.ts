import { ItemDaReceita } from '../../models/prescription.model';

export type ModoDoReceituario = 'novo' | 'receita' | 'pedido';

export interface LinhaDeMedicamento {
  chave: number;
  medicamento: string;
  posologia: string;
}

export interface LinhaDeExame {
  chave: number;
  id: number | null;
  descricao: string;
}

export const TITULO_MAXIMO = 120;

export const MENSAGEM_NADA_PREENCHIDO = 'Preencha ao menos um medicamento, as observações ou um exame.';
export const MENSAGEM_RECEITA_VAZIA = 'A receita precisa de ao menos um medicamento ou de observações.';
export const MENSAGEM_PEDIDO_VAZIO = 'O pedido precisa de ao menos um exame.';

export function itensPreenchidos(linhas: readonly LinhaDeMedicamento[]): ItemDaReceita[] {
  return linhas
    .map(linha => ({ medicamento: linha.medicamento.trim(), posologia: linha.posologia.trim() }))
    .filter(item => item.medicamento !== '' && item.posologia !== '');
}

// Linha só com o medicamento (ou só com a posologia) não pode sumir calada no salvar.
export function primeiraLinhaIncompleta(linhas: readonly LinhaDeMedicamento[]): number | null {
  const indice = linhas.findIndex(linha => (linha.medicamento.trim() === '') !== (linha.posologia.trim() === ''));
  return indice < 0 ? null : indice + 1;
}

export function examesPreenchidos(linhas: readonly LinhaDeExame[]): { id?: number; descricao: string }[] {
  return linhas
    .map(linha => ({ id: linha.id, descricao: linha.descricao.trim() }))
    .filter(exame => exame.descricao !== '')
    .map(exame => (exame.id === null ? { descricao: exame.descricao } : { id: exame.id, descricao: exame.descricao }));
}

export function textoOuNulo(texto: string): string | null {
  const aparado = texto.trim();
  return aparado === '' ? null : aparado;
}

export function tituloDaReceita(titulo: string, itens: readonly ItemDaReceita[], hoje: Date): string {
  const digitado = titulo.trim();
  if (digitado.length >= 2) return digitado.slice(0, TITULO_MAXIMO);
  const primeiro = itens[0]?.medicamento ?? '';
  if (primeiro.length >= 2) return primeiro.slice(0, TITULO_MAXIMO);
  return `Receita ${hoje.toLocaleDateString('pt-BR')}`;
}

// A receita aceita várias consultas; o pedido, uma só: com mais de uma marcada, não há como escolher por ele.
export function consultaDoPedido(ids: readonly number[]): number | null {
  return ids.length === 1 ? ids[0] : null;
}
