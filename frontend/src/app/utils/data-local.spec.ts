import {
  dataLocal,
  deDataLocal,
  diaDaSemanaCurto,
  diaEMes,
  diaLocalDe,
  diasDaSemana,
  diasDoMes,
  ehDiaValido,
  gradeDoMes,
  intervaloDaSemana,
  mesEAno,
  mesmoDiaLocal,
  nomeDoMes,
  somarDias,
  somarMeses
} from './data-local';

describe('data local da agenda', () => {
  it('às 23h30 a data continua sendo a do relógio local, não a do UTC', () => {
    const tardeDaNoite = new Date(2026, 10, 5, 23, 30);

    expect(dataLocal(tardeDaNoite)).toBe('2026-11-05');
  });

  it('lê AAAA-MM-DD como meia-noite local', () => {
    const data = deDataLocal('2026-11-06');

    expect([data.getFullYear(), data.getMonth(), data.getDate(), data.getHours()]).toEqual([2026, 10, 6, 0]);
  });

  it('soma dias atravessando o fim do mês e do ano', () => {
    expect(somarDias('2026-10-31', 1)).toBe('2026-11-01');
    expect(somarDias('2026-11-01', -1)).toBe('2026-10-31');
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
  });

  it.each([
    ['2026-11-04', 'uma quarta'],
    ['2026-11-02', 'a própria segunda'],
    ['2026-11-08', 'um domingo']
  ])('a semana de %s (%s) vai de segunda a domingo', dia => {
    expect(diasDaSemana(dia)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08']);
  });

  it.each([
    ['2026-11-06', true],
    ['2026-02-30', false],
    ['2026-13-01', false],
    ['06/11/2026', false],
    ['', false],
    [null, false]
  ])('%s é um dia válido: %s', (texto, valido) => {
    expect(ehDiaValido(texto)).toBe(valido);
  });

  it('nomeia o dia da semana em português e mostra dia/mês', () => {
    expect(diasDaSemana('2026-11-04').map(diaDaSemanaCurto)).toEqual(['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']);
    expect(diaEMes('2026-11-06')).toBe('06/11');
  });

  it('soma meses e, do dia 31, cai no último dia do mês mais curto', () => {
    expect(somarMeses('2026-11-11', 1)).toBe('2026-12-11');
    expect(somarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(somarMeses('2026-03-31', -1)).toBe('2026-02-28');
    expect(somarMeses('2026-12-15', 1)).toBe('2027-01-15');
  });

  it('o mês tem os seus dias, e a grade vai da segunda antes do dia 1 ao domingo depois do último', () => {
    const novembro = diasDoMes('2026-11-11');
    const grade = gradeDoMes('2026-11-11');

    expect([novembro.length, novembro[0], novembro[29]]).toEqual([30, '2026-11-01', '2026-11-30']);
    expect(diasDoMes('2028-02-10')).toHaveLength(29);
    expect([grade.length, grade[0], grade[41]]).toEqual([42, '2026-10-26', '2026-12-06']);
    expect(gradeDoMes('2027-02-01')).toHaveLength(28);
  });

  it('nomeia o mês em português', () => {
    expect(nomeDoMes('2026-11-11')).toBe('novembro');
    expect(mesEAno('2026-03-02')).toBe('março de 2026');
  });

  it('o intervalo da semana vai da segunda ao domingo, também quando atravessa o mês', () => {
    expect(intervaloDaSemana('2026-11-06')).toBe('02/11 a 08/11');
    expect(intervaloDaSemana('2026-11-01')).toBe('26/10 a 01/11');
  });

  it('o dia de um instante com fuso é o do relógio local', () => {
    const instante = new Date(2026, 10, 5, 23, 30).toISOString();

    expect(diaLocalDe(instante)).toBe('2026-11-05');
    expect(mesmoDiaLocal(instante, '2026-11-05')).toBe(true);
    expect(mesmoDiaLocal(instante, '2026-11-06')).toBe(false);
  });
});
