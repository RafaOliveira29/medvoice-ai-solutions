export interface ParteDoTrecho {
  texto: string;
  destaque: boolean;
}

const MARCADO = /\[\[([\s\S]+?)\]\]/g;

export function partesDoTrecho(trecho: string): ParteDoTrecho[] {
  const partes: ParteDoTrecho[] = [];
  let posicao = 0;
  for (const marcado of trecho.matchAll(MARCADO)) {
    if (marcado.index > posicao) {
      partes.push({ texto: trecho.slice(posicao, marcado.index), destaque: false });
    }
    partes.push({ texto: marcado[1], destaque: true });
    posicao = marcado.index + marcado[0].length;
  }
  if (posicao < trecho.length) {
    partes.push({ texto: trecho.slice(posicao), destaque: false });
  }
  return partes;
}
