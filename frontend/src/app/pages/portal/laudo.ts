export interface SecaoDoLaudo {
  titulo: string;
  texto: string;
}

// O laudo chega em Markdown com títulos "### ". Aqui ele vira texto puro por seção: nada de HTML vindo do servidor.
export function secoesDoLaudo(laudo: string | null): SecaoDoLaudo[] {
  if (!laudo || !laudo.trim()) return [];
  return laudo
    .split(/^### /m)
    .map(parte => parte.trim())
    .filter(parte => parte !== '')
    .map((parte, indice) => {
      const comTitulo = indice > 0 || laudo.trimStart().startsWith('### ');
      if (!comTitulo) return { titulo: '', texto: parte };
      const [titulo, ...resto] = parte.split('\n');
      return { titulo: titulo.trim(), texto: resto.join('\n').trim() };
    });
}
