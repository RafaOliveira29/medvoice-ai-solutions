import { secoesDoLaudo } from './laudo';

describe('secoesDoLaudo', () => {
  it('separa o laudo pelas seções "### ", com título e texto', () => {
    const laudo = '### Identificação\nMaria, 34 anos\n\n### Queixa principal\nDor de cabeça\n\n### Conduta\nRepouso\nHidratação\n';

    expect(secoesDoLaudo(laudo)).toEqual([
      { titulo: 'Identificação', texto: 'Maria, 34 anos' },
      { titulo: 'Queixa principal', texto: 'Dor de cabeça' },
      { titulo: 'Conduta', texto: 'Repouso\nHidratação' }
    ]);
  });

  it('texto antes da primeira seção vira uma seção sem título', () => {
    expect(secoesDoLaudo('Observação geral\n### Conduta\nRepouso')).toEqual([
      { titulo: '', texto: 'Observação geral' },
      { titulo: 'Conduta', texto: 'Repouso' }
    ]);
  });

  it('laudo sem seções vira um texto só', () => {
    expect(secoesDoLaudo('Retorno em 30 dias.')).toEqual([{ titulo: '', texto: 'Retorno em 30 dias.' }]);
  });

  it.each([null, '', '   \n '])('laudo vazio (%j) não tem seção', (laudo) => {
    expect(secoesDoLaudo(laudo)).toEqual([]);
  });

  it('marcação vinda do servidor continua texto, sem virar HTML', () => {
    expect(secoesDoLaudo('### Conduta\n<img src=x onerror=alert(1)>')).toEqual([
      { titulo: 'Conduta', texto: '<img src=x onerror=alert(1)>' }
    ]);
  });
});
