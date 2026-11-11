import { consultaDoPedido, examesPreenchidos, itensPreenchidos, primeiraLinhaIncompleta, textoOuNulo, tituloDaReceita } from './receituario';

const HOJE = new Date(2026, 10, 11, 12);

describe('receituario', () => {
  it('itens: apara e ignora a linha toda vazia', () => {
    const linhas = [
      { chave: 1, medicamento: '  Dipirona 500 mg ', posologia: ' 6/6 h ' },
      { chave: 2, medicamento: '', posologia: '   ' }
    ];

    expect(itensPreenchidos(linhas)).toEqual([{ medicamento: 'Dipirona 500 mg', posologia: '6/6 h' }]);
  });

  it('linha só com um dos dois campos é incompleta, contada a partir de 1', () => {
    expect(primeiraLinhaIncompleta([{ chave: 1, medicamento: 'A', posologia: 'B' }, { chave: 2, medicamento: 'C', posologia: ' ' }])).toBe(2);
    expect(primeiraLinhaIncompleta([{ chave: 1, medicamento: '', posologia: '' }])).toBeNull();
  });

  it('exames: mantém o id dos que já existem e manda os novos sem id', () => {
    const linhas = [
      { chave: 1, id: 7, descricao: ' Hemograma ' },
      { chave: 2, id: null, descricao: 'TSH' },
      { chave: 3, id: null, descricao: '  ' }
    ];

    expect(examesPreenchidos(linhas)).toEqual([{ id: 7, descricao: 'Hemograma' }, { descricao: 'TSH' }]);
  });

  it('título: o digitado, senão o primeiro medicamento, senão Receita e a data', () => {
    const itens = [{ medicamento: 'Amoxicilina 500 mg', posologia: '8/8 h' }];

    expect(tituloDaReceita('  Antibiótico ', itens, HOJE)).toBe('Antibiótico');
    expect(tituloDaReceita(' ', itens, HOJE)).toBe('Amoxicilina 500 mg');
    expect(tituloDaReceita('', [{ medicamento: 'x'.repeat(150), posologia: 'p' }], HOJE)).toHaveLength(120);
    expect(tituloDaReceita('', [], HOJE)).toBe('Receita 11/11/2026');
  });

  it('o pedido só leva a consulta quando exatamente uma está marcada', () => {
    expect(consultaDoPedido([])).toBeNull();
    expect(consultaDoPedido([4])).toBe(4);
    expect(consultaDoPedido([4, 5])).toBeNull();
  });

  it('texto vazio vira nulo', () => {
    expect(textoOuNulo('   ')).toBeNull();
    expect(textoOuNulo(' oi ')).toBe('oi');
  });
});
