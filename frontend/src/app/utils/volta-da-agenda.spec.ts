import { ESTADO_DO_AGENDAR, lerEstadoDoAgendar } from './volta-da-agenda';

describe('lerEstadoDoAgendar', () => {
  it('lê o agendamento criado e o endereço da agenda para o Voltar', () => {
    expect(lerEstadoDoAgendar({ [ESTADO_DO_AGENDAR]: { agendado: 12, voltarPara: '/agenda?visao=mes&dia=2026-11-04' } })).toEqual({
      agendado: 12,
      voltarPara: '/agenda?visao=mes&dia=2026-11-04'
    });
    expect(lerEstadoDoAgendar({ [ESTADO_DO_AGENDAR]: { agendado: null, voltarPara: '/agenda' } })).toEqual({ agendado: null, voltarPara: '/agenda' });
  });

  it.each([
    'https://exemplo.test/agenda',
    '//exemplo.test/agenda',
    '/agendar',
    '/agenda-falsa',
    '/patients/9',
    '/agenda?dia=2026-11-04#x',
    'javascript:alert(1)'
  ])('recusa %s como destino do Voltar', voltarPara => {
    expect(lerEstadoDoAgendar({ [ESTADO_DO_AGENDAR]: { agendado: 3, voltarPara } }).voltarPara).toBeNull();
  });

  it.each([0, -4, 2.5, '7', null])('recusa %s como agendamento criado', agendado => {
    expect(lerEstadoDoAgendar({ [ESTADO_DO_AGENDAR]: { agendado, voltarPara: null } }).agendado).toBeNull();
  });

  it.each([null, undefined, 'texto', {}, { navigationId: 2 }, { [ESTADO_DO_AGENDAR]: 'x' }])('estado sem nada nosso (%s) dá vazio', estado => {
    expect(lerEstadoDoAgendar(estado)).toEqual({ agendado: null, voltarPara: null });
  });
});
