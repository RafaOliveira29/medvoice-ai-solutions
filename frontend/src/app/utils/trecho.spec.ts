import { partesDoTrecho } from './trecho';

describe('partesDoTrecho', () => {
  it('separa o termo marcado do texto em volta, sem perder os espaços', () => {
    expect(partesDoTrecho('a [[História]], de ontem')).toEqual([
      { texto: 'a ', destaque: false },
      { texto: 'História', destaque: true },
      { texto: ', de ontem', destaque: false }
    ]);
  });

  it('aceita vários marcadores, inclusive no começo e no fim', () => {
    expect(partesDoTrecho('[[dor]] e [[febre]]')).toEqual([
      { texto: 'dor', destaque: true },
      { texto: ' e ', destaque: false },
      { texto: 'febre', destaque: true }
    ]);
  });

  it('sem marcador, é tudo texto comum', () => {
    expect(partesDoTrecho('sem destaque')).toEqual([{ texto: 'sem destaque', destaque: false }]);
  });

  it('marcador sem fechar fica como texto, igual ao que está no laudo', () => {
    expect(partesDoTrecho('valor [[ aberto')).toEqual([{ texto: 'valor [[ aberto', destaque: false }]);
  });

  it('marcador vazio fica como texto', () => {
    expect(partesDoTrecho('antes [[]] depois')).toEqual([{ texto: 'antes [[]] depois', destaque: false }]);
  });

  it('o termo pode ter quebra de linha', () => {
    expect(partesDoTrecho('[[dor\nde cabeça]]')).toEqual([{ texto: 'dor\nde cabeça', destaque: true }]);
  });

  it('trecho vazio não gera parte', () => {
    expect(partesDoTrecho('')).toEqual([]);
  });

  it('chamadas seguidas dão o mesmo resultado', () => {
    expect(partesDoTrecho('[[a]] b')).toEqual(partesDoTrecho('[[a]] b'));
  });
});
