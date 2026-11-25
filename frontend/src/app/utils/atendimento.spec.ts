import { idDoAgendamento, querEscreverAMao, veioDaAgenda } from './atendimento';

describe('veioDaAgenda', () => {
  it('só o valor exato "agenda" tem efeito', () => {
    expect(veioDaAgenda('agenda')).toBe(true);
  });

  it.each([[null], [''], ['Agenda'], ['agenda '], ['/agenda'], ['https://exemplo.invalid'], ['perfil']])('ignora %j', origem => {
    expect(veioDaAgenda(origem)).toBe(false);
  });
});

describe('idDoAgendamento', () => {
  it.each([
    ['1', 1],
    ['12', 12],
    ['9007199254740991', Number.MAX_SAFE_INTEGER]
  ])('aceita o inteiro positivo %s', (texto, id) => {
    expect(idDoAgendamento(texto)).toBe(id);
  });

  it.each([[null], [''], ['abc'], ['0'], ['-1'], ['1.5'], ['1e3'], ['012'], [' 12'], ['12abc'], ['0x10']])(
    'ignora %j',
    texto => {
      expect(idDoAgendamento(texto)).toBeNull();
    }
  );

  it('ignora o inteiro acima do seguro, que o JS arredondaria para outro id', () => {
    expect(idDoAgendamento('9007199254740992')).toBeNull();
    expect(idDoAgendamento('9007199254740993')).toBeNull();
    expect(idDoAgendamento('99999999999999999999')).toBeNull();
  });
});

describe('querEscreverAMao', () => {
  it('só o valor exato "a-mao" abre o editor', () => {
    expect(querEscreverAMao('a-mao')).toBe(true);
  });

  it.each([[null], [''], ['A-MAO'], ['a-mao '], ['sim'], ['1']])('ignora %j', valor => {
    expect(querEscreverAMao(valor)).toBe(false);
  });
});
