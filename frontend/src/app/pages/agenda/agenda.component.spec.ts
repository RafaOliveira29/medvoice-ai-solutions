import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AgendaComponent } from './agenda.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { MENSAGEM_SEM_PRONTUARIO } from '../../services/me.service';
import { Appointment } from '../../models/appointment.model';
import { UsuarioSessao } from '../../models/auth.model';
import { Papel } from '../../models/enums';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const AGORA = new Date(2026, 10, 6, 10, 0);

function usuario(role: Papel): UsuarioSessao {
  return {
    id: 3,
    name: 'Conta de teste',
    email: `${role}@medvoice.local`,
    role,
    specialty: role === 'medico' ? 'clinica_geral' : null,
    patient_id: role === 'paciente' ? 9 : null
  };
}

function agendamento(id: number, dia: number, hora: number, minuto: number, mudancas: Partial<Appointment> = {}): Appointment {
  return {
    id,
    inicio: new Date(2026, 10, dia, hora, minuto).toISOString(),
    fim: new Date(2026, 10, dia, hora, minuto + 30).toISOString(),
    status: 'agendado',
    origem: 'paciente',
    medico_id: 3,
    medico_nome: 'Dra. Helena Martins',
    medico_especialidade: 'clinica_geral',
    paciente_id: 9,
    paciente_nome: `Paciente ${id}`,
    consultation_id: null,
    ...mudancas
  };
}

const SEMANA: Appointment[] = [
  agendamento(2, 6, 14, 30),
  agendamento(1, 6, 9, 0, { status: 'confirmado' }),
  agendamento(3, 6, 16, 0, { status: 'cancelado' }),
  agendamento(4, 4, 11, 0, { status: 'realizado', consultation_id: 40 })
];

describe('AgendaComponent', () => {
  let fixture: ComponentFixture<AgendaComponent>;
  let controle: HttpTestingController;
  let tela: HTMLElement;

  function abrir(role: Papel): void {
    vi.useFakeTimers({ now: AGORA, toFake: ['Date', 'setInterval', 'clearInterval'] });
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: usuario(role) }));
    TestBed.configureTestingModule({
      imports: [AgendaComponent],
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AgendaComponent);
    tela = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  }

  async function abrirNaRota(role: Papel, url: string): Promise<void> {
    vi.useFakeTimers({ now: AGORA, toFake: ['Date', 'setInterval', 'clearInterval'] });
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: usuario(role) }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'agenda', component: AgendaComponent }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, AgendaComponent);
    fixture = harness.fixture as unknown as ComponentFixture<AgendaComponent>;
    tela = harness.routeNativeElement as HTMLElement;
  }

  function urlAtual(): string {
    return TestBed.inject(Router).url;
  }

  function visoes(): HTMLButtonElement[] {
    return Array.from(tela.querySelectorAll<HTMLButtonElement>('.agenda__visao'));
  }

  function opcoesDoMedico(): string[] {
    return Array.from(tela.querySelector<HTMLSelectElement>('select')!.options).map(opcao => opcao.textContent?.trim() ?? '');
  }

  const MEDICOS = [
    { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral' },
    { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia' }
  ];

  afterEach(() => {
    controle.verify();
    fixture.destroy();
    sessionStorage.clear();
    vi.useRealTimers();
  });

  function pedidoDaSemana(url: string): TestRequest {
    return controle.expectOne(req => req.url === url && req.method === 'GET');
  }

  async function responder(pedido: TestRequest, lista: Appointment[]): Promise<void> {
    pedido.flush(lista);
    await fixture.whenStable();
  }

  function horarios(): string[] {
    return Array.from(tela.querySelectorAll('.agendamento__horario')).map(item => item.textContent?.trim() ?? '');
  }

  function badges(): string[] {
    return Array.from(tela.querySelectorAll('.status-badge')).map(item => item.textContent?.trim() ?? '');
  }

  function botao(texto: string, indice = 0): HTMLButtonElement {
    return Array.from(tela.querySelectorAll<HTMLButtonElement>('button')).filter(item => item.textContent?.trim() === texto)[indice];
  }

  async function clicar(elemento: HTMLElement): Promise<void> {
    elemento.click();
    await fixture.whenStable();
  }

  it('o médico lê a própria semana, sem escolher médico, e vê o dia de hoje em ordem de horário', async () => {
    abrir('medico');
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect(pedido.request.params.get('data_inicio')).toBe('2026-11-02');
    expect(pedido.request.params.get('data_fim')).toBe('2026-11-08');
    expect(pedido.request.params.has('medico_id')).toBe(false);
    controle.expectNone(`${API}/doctors`);
    await responder(pedido, SEMANA);

    expect(tela.querySelector('h1')?.textContent).toBe('Agenda');
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('sex, 06/11');
    expect(horarios()).toEqual(['09:00 – 09:30', '14:30 – 15:00', '16:00 – 16:30']);
    expect(tela.querySelector('select')).toBeNull();
    expect(Array.from(tela.querySelectorAll('.agendamento__acoes a')).map(link => link.textContent?.trim())).toEqual(['Atender', 'Atender']);
  });

  it('o médico que volta depois de atender vê, só com a recarga, o cartão realizado e o link do laudo certo', async () => {
    abrir('medico');
    await responder(pedidoDaSemana(`${API}/appointments`), [agendamento(1, 6, 9, 0)]);
    expect(tela.querySelector('.status-badge')?.textContent?.trim()).toBe('Agendado');
    expect(tela.querySelector('.agendamento__acoes a')?.getAttribute('href')).toBe('/patients/9/consultations/new?appointment_id=1');
    fixture.destroy();

    fixture = TestBed.createComponent(AgendaComponent);
    tela = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await responder(pedidoDaSemana(`${API}/appointments`), [agendamento(1, 6, 9, 0, { status: 'realizado', consultation_id: 40 })]);

    const links = Array.from(tela.querySelectorAll('.agendamento__acoes a'));
    expect(tela.querySelector('.status-badge')?.textContent?.trim()).toBe('Realizado');
    expect(links.map(link => link.textContent?.trim())).toEqual(['Ver laudo']);
    expect(links[0].getAttribute('href')).toBe('/patients/9/consultations/40/report?origem=agenda');
    expect(tela.querySelectorAll('.agendamento__acoes button')).toHaveLength(0);
  });

  it('a recepcionista vê todos, escolhe um médico e a semana recarrega filtrada', async () => {
    abrir('recepcionista');
    controle.expectOne(`${API}/doctors`).flush([
      { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral' },
      { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia' }
    ]);
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    const seletor = tela.querySelector<HTMLSelectElement>('select')!;
    expect(Array.from(seletor.options).map(opcao => opcao.textContent?.trim())).toEqual([
      'Todos os médicos',
      'Dra. Helena Martins · Clínica geral',
      'Dr. Paulo Lima · Cardiologia'
    ]);
    expect(tela.querySelector('h1')?.textContent).toBe('Agenda geral');
    expect(botao('Confirmar presença')).toBeTruthy();

    seletor.value = '4';
    seletor.dispatchEvent(new Event('change'));
    const filtrado = pedidoDaSemana(`${API}/appointments`);

    expect(filtrado.request.params.get('medico_id')).toBe('4');
    await responder(filtrado, []);
    expect(tela.querySelector('.agenda__vazio')?.textContent?.trim()).toBe('Nenhum agendamento em sex, 06/11.');
  });

  it('o paciente lê a própria agenda pelo /me e só pode cancelar o que ainda não aconteceu', async () => {
    abrir('paciente');
    await responder(pedidoDaSemana(`${API}/me/appointments`), SEMANA);

    expect(tela.querySelector('h1')?.textContent).toBe('Meus agendamentos');
    expect(Array.from(tela.querySelectorAll('.agendamento__acoes button')).map(acao => acao.textContent?.trim())).toEqual(['Cancelar']);
    expect(tela.querySelector('.agendamento__acoes a')).toBeNull();
  });

  it('paciente sem prontuário vê a mesma orientação do portal', async () => {
    abrir('paciente');
    pedidoDaSemana(`${API}/me/appointments`).flush({ detail: 'Sem ficha' }, { status: 403, statusText: 'Forbidden' });
    await fixture.whenStable();

    expect(tela.querySelector('.agenda__estado')?.textContent?.trim()).toBe(MENSAGEM_SEM_PRONTUARIO);
  });

  it('falha ao carregar mostra o erro com Tentar novamente, que pede de novo', async () => {
    abrir('medico');
    pedidoDaSemana(`${API}/appointments`).flush({ detail: 'Erro interno' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(tela.querySelector('.agenda__estado p')?.textContent).toBe('Não foi possível carregar a agenda.');
    await clicar(botao('Tentar novamente'));
    await responder(pedidoDaSemana(`${API}/appointments`), []);

    expect(tela.querySelector('.agenda__vazio')).toBeTruthy();
  });

  it('enquanto carrega mostra o aviso de carregamento, e o dia vazio não fica carregando', async () => {
    abrir('medico');

    expect(tela.querySelector('.agenda__estado')?.textContent?.trim()).toBe('Carregando a agenda...');
    await responder(pedidoDaSemana(`${API}/appointments`), [agendamento(9, 4, 9, 0)]);

    expect(tela.querySelector('.agenda__vazio')?.textContent?.trim()).toBe('Nenhum agendamento em sex, 06/11.');
    expect(tela.querySelector('[role="status"]')).toBeNull();
  });

  it('a faixa conta por dia só o que ocupa ou aconteceu, e trocar de dia na semana não pede de novo', async () => {
    abrir('recepcionista');
    controle.expectOne(`${API}/doctors`).flush([]);
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);
    const dias = (): HTMLButtonElement[] => Array.from(tela.querySelectorAll<HTMLButtonElement>('.faixa__dia'));

    expect(dias()[4].getAttribute('aria-label')).toBe('sex, 06/11: 2 agendamentos');
    expect(dias()[2].getAttribute('aria-label')).toBe('qua, 04/11: 1 agendamento');

    await clicar(dias()[2]);
    controle.expectNone(req => req.url === `${API}/appointments`);

    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('qua, 04/11');
    expect(badges()).toEqual(['Realizado']);
  });

  it('o ‹ na segunda-feira vai para o domingo anterior e carrega a semana dele', async () => {
    abrir('medico');
    await responder(pedidoDaSemana(`${API}/appointments`), []);
    await clicar(Array.from(tela.querySelectorAll<HTMLButtonElement>('.faixa__dia'))[0]);
    controle.expectNone(req => req.url === `${API}/appointments`);

    await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Dia anterior"]')!);
    const anterior = pedidoDaSemana(`${API}/appointments`);

    expect(anterior.request.params.get('data_inicio')).toBe('2026-10-26');
    expect(anterior.request.params.get('data_fim')).toBe('2026-11-01');
    await responder(anterior, []);
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('dom, 01/11');
  });

  it('Confirmar presença muda o badge na hora e mantém a resposta do servidor', async () => {
    abrir('recepcionista');
    controle.expectOne(`${API}/doctors`).flush([]);
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    await clicar(botao('Confirmar presença'));

    expect(badges()).toEqual(['Confirmado', 'Confirmado', 'Cancelado']);
    const pedido = controle.expectOne(`${API}/appointments/2/status`);
    expect(pedido.request.method).toBe('PATCH');
    expect(pedido.request.body).toEqual({ status: 'confirmado' });
    pedido.flush({ ...SEMANA[0], status: 'confirmado' });
    await fixture.whenStable();

    expect(badges()).toEqual(['Confirmado', 'Confirmado', 'Cancelado']);
    expect(tela.querySelector('.agenda__aviso')).toBeNull();
  });

  it('se o servidor recusa, o cartão volta ao que era e a recusa aparece acima da lista', async () => {
    abrir('recepcionista');
    controle.expectOne(`${API}/doctors`).flush([]);
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    await clicar(botao('Confirmar presença'));
    controle
      .expectOne(`${API}/appointments/2/status`)
      .flush({ detail: 'Transição de status inválida.' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(badges()).toEqual(['Confirmado', 'Agendado', 'Cancelado']);
    expect(tela.querySelector('.agenda__aviso')?.textContent?.trim()).toBe('Transição de status inválida.');
    expect(botao('Confirmar presença').disabled).toBe(false);
  });

  it('o paciente cancela depois de confirmar a pergunta no cartão', async () => {
    abrir('paciente');
    await responder(pedidoDaSemana(`${API}/me/appointments`), SEMANA);

    await clicar(botao('Cancelar'));
    await clicar(botao('Sim, cancelar'));
    const pedido = controle.expectOne(`${API}/me/appointments/2/status`);

    expect(pedido.request.body).toEqual({ status: 'cancelado' });
    pedido.flush({ ...SEMANA[0], status: 'cancelado' });
    await fixture.whenStable();
    expect(badges()).toEqual(['Confirmado', 'Cancelado', 'Cancelado']);
  });

  it.each([
    ['medico', null],
    ['recepcionista', '/agendar'],
    ['paciente', '/agendar']
  ] as const)('o %s tem o link Agendar consulta: %s', async (role, destino) => {
    abrir(role);
    if (role === 'recepcionista') controle.expectOne(`${API}/doctors`).flush([]);
    await responder(pedidoDaSemana(`${API}/${role === 'paciente' ? 'me/' : ''}appointments`), []);

    expect(tela.querySelector('.agenda__agendar')?.getAttribute('href') ?? null).toBe(destino);
  });

  it.each([
    ['2026-11-11', '2026-11-09', '2026-11-15', 'qua, 11/11'],
    ['2026-02-30', '2026-11-02', '2026-11-08', 'sex, 06/11']
  ])('aberta com ?dia=%s, carrega a semana de %s e mostra %s', async (dia, inicio, fim, rotulo) => {
    await abrirNaRota('medico', `/agenda?dia=${dia}`);
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect([pedido.request.params.get('data_inicio'), pedido.request.params.get('data_fim')]).toEqual([inicio, fim]);
    await responder(pedido, []);
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe(rotulo);
  });

  it('o relógio da tela libera o Marcar falta quando o horário termina, sem recarregar', async () => {
    abrir('recepcionista');
    controle.expectOne(`${API}/doctors`).flush([]);
    await responder(pedidoDaSemana(`${API}/appointments`), [agendamento(5, 6, 10, 0)]);

    expect(botao('Marcar falta').disabled).toBe(true);

    vi.advanceTimersByTime(31 * 60_000);
    await fixture.whenStable();

    expect(botao('Marcar falta').disabled).toBe(false);
  });

  it('o médico troca para a Semana sem pedir de novo, grava ?visao=semana e as setas andam sete dias', async () => {
    await abrirNaRota('medico', '/agenda');
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    expect(visoes().map(item => [item.textContent?.trim(), item.getAttribute('aria-pressed')])).toEqual([
      ['Dia', 'true'],
      ['Semana', 'false'],
      ['Mês', 'false']
    ]);
    await clicar(visoes()[1]);
    controle.expectNone(req => req.url === `${API}/appointments`);

    expect(urlAtual()).toBe('/agenda?visao=semana');
    expect(visoes()[1].getAttribute('aria-pressed')).toBe('true');
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('02/11 a 08/11');
    expect(tela.querySelectorAll('.semana__dia')).toHaveLength(7);
    expect(tela.querySelector('app-faixa-de-dias')).toBeNull();
    expect(tela.querySelector('.agenda__titulo-do-dia')?.textContent).toBe('Agendamentos de sex, 06/11');
    expect(badges()).toEqual(['Confirmado', 'Agendado', 'Cancelado']);
    expect(botao('Hoje').disabled).toBe(false);

    await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Próxima semana"]')!);
    const seguinte = pedidoDaSemana(`${API}/appointments`);

    expect([seguinte.request.params.get('data_inicio'), seguinte.request.params.get('data_fim')]).toEqual(['2026-11-09', '2026-11-15']);
    await responder(seguinte, []);
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('09/11 a 15/11');
    expect(tela.querySelector('[aria-label="Semana anterior"]')).toBeTruthy();
    expect(urlAtual()).toBe('/agenda?visao=semana&dia=2026-11-13');
  });

  it('aberta com ?visao=semana, tocar num dia continua na Semana, mostra o dia embaixo e leva o foco até ele', async () => {
    await abrirNaRota('medico', '/agenda?visao=semana');
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    expect(tela.querySelectorAll('.semana__dia')).toHaveLength(7);
    const quarta = Array.from(tela.querySelectorAll<HTMLButtonElement>('.semana__abrir'))[2];
    await clicar(quarta);
    controle.expectNone(req => req.url === `${API}/appointments`);

    expect(urlAtual()).toBe('/agenda?visao=semana&dia=2026-11-04');
    expect(visoes()[1].getAttribute('aria-pressed')).toBe('true');
    expect(tela.querySelectorAll('.semana__dia')).toHaveLength(7);
    expect(tela.querySelector('app-faixa-de-dias')).toBeNull();
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('02/11 a 08/11');
    expect(quarta.getAttribute('aria-pressed')).toBe('true');
    expect(tela.querySelector('.agenda__titulo-do-dia')?.textContent).toBe('Agendamentos de qua, 04/11');
    expect(badges()).toEqual(['Realizado']);
    expect(document.activeElement).toBe(tela.querySelector('.agenda__titulo-do-dia'));
  });

  it.each(['ano', ''])('com ?visao=%s, que não existe, a agenda abre na Dia', async valor => {
    await abrirNaRota('medico', `/agenda?visao=${valor}`);
    await responder(pedidoDaSemana(`${API}/appointments`), []);

    expect(visoes()[0].getAttribute('aria-pressed')).toBe('true');
    expect(tela.querySelector('app-faixa-de-dias')).toBeTruthy();
  });

  it('a recepção aberta na Semana espera os médicos e entra no primeiro, sem "Todos os médicos"', async () => {
    await abrirNaRota('recepcionista', '/agenda?visao=semana');
    controle.expectNone(req => req.url === `${API}/appointments`);
    expect(tela.querySelector('.agenda__estado')?.textContent?.trim()).toBe('Carregando a agenda...');

    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await fixture.whenStable();
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect(pedido.request.params.get('medico_id')).toBe('3');
    await responder(pedido, SEMANA);
    expect(opcoesDoMedico()).toEqual(['Dra. Helena Martins · Clínica geral', 'Dr. Paulo Lima · Cardiologia']);

    await clicar(visoes()[0]);
    controle.expectNone(req => req.url === `${API}/appointments`);
    expect(opcoesDoMedico()[0]).toBe('Todos os médicos');
    expect(tela.querySelector<HTMLSelectElement>('select')!.value).toBe('3');
  });

  it('a recepção com "Todos os médicos" que passa para a Semana carrega a do primeiro médico', async () => {
    abrir('recepcionista');
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    await clicar(visoes()[1]);
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect(pedido.request.params.get('medico_id')).toBe('3');
    await responder(pedido, []);
    expect(tela.querySelector('.semana__dia')).toBeTruthy();
  });

  it('a recepção sem médico cadastrado vê o aviso na Semana, sem pedir a agenda', async () => {
    await abrirNaRota('recepcionista', '/agenda?visao=semana');
    controle.expectOne(`${API}/doctors`).flush([]);
    await fixture.whenStable();

    controle.expectNone(req => req.url === `${API}/appointments`);
    expect(tela.querySelector('.agenda__estado')?.textContent?.trim()).toBe('Nenhum médico cadastrado para mostrar a semana.');
  });

  it('se a lista de médicos falha na Semana, Tentar novamente pede os médicos e a semana', async () => {
    await abrirNaRota('recepcionista', '/agenda?visao=semana');
    controle.expectOne(`${API}/doctors`).flush({ detail: 'Erro interno' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(tela.querySelector('.agenda__estado p')?.textContent).toBe('Não foi possível carregar a agenda.');
    await clicar(botao('Tentar novamente'));
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await fixture.whenStable();

    expect(pedidoDaSemana(`${API}/appointments`).request.params.get('medico_id')).toBe('3');
  });

  it('o paciente não tem o seletor de visão e ignora ?visao=semana', async () => {
    await abrirNaRota('paciente', '/agenda?visao=semana');
    await responder(pedidoDaSemana(`${API}/me/appointments`), SEMANA);

    expect(tela.querySelector('.agenda__visoes')).toBeNull();
    expect(tela.querySelector('app-faixa-de-dias')).toBeTruthy();
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('sex, 06/11');
  });

  function periodoPedido(pedido: TestRequest): [string | null, string | null] {
    return [pedido.request.params.get('data_inicio'), pedido.request.params.get('data_fim')];
  }

  it('o médico troca para o Mês, que pede do dia 1 ao último, e as setas andam um mês', async () => {
    await abrirNaRota('medico', '/agenda');
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    await clicar(visoes()[2]);
    const mes = pedidoDaSemana(`${API}/appointments`);

    expect(periodoPedido(mes)).toEqual(['2026-11-01', '2026-11-30']);
    await responder(mes, SEMANA);
    expect(urlAtual()).toBe('/agenda?visao=mes');
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('novembro de 2026');
    expect(tela.querySelectorAll('.mes__grade .mes__dia')).toHaveLength(30);
    expect(tela.querySelector('app-faixa-de-dias')).toBeNull();
    expect(botao('Hoje').disabled).toBe(false);

    await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Próximo mês"]')!);
    const dezembro = pedidoDaSemana(`${API}/appointments`);

    expect(periodoPedido(dezembro)).toEqual(['2026-12-01', '2026-12-31']);
    await responder(dezembro, []);
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('dezembro de 2026');
    expect(tela.querySelector('[aria-label="Mês anterior"]')).toBeTruthy();
  });

  it('aberta no dia 31 com ?visao=mes, o próximo mês para no último dia dele', async () => {
    await abrirNaRota('medico', '/agenda?dia=2026-10-31&visao=mes');
    const outubro = pedidoDaSemana(`${API}/appointments`);

    expect(periodoPedido(outubro)).toEqual(['2026-10-01', '2026-10-31']);
    await responder(outubro, []);
    await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Próximo mês"]')!);
    const novembro = pedidoDaSemana(`${API}/appointments`);

    expect(periodoPedido(novembro)).toEqual(['2026-11-01', '2026-11-30']);
    await responder(novembro, []);
    expect(tela.querySelector<HTMLInputElement>('.agenda__data')!.value).toBe('2026-11-30');
  });

  it('tocar num dia do Mês continua no Mês, sem pedir de novo, e mostra o dia embaixo da grade', async () => {
    await abrirNaRota('medico', '/agenda?visao=mes');
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    const quarta = Array.from(tela.querySelectorAll<HTMLButtonElement>('.mes__grade .mes__dia'))[3];
    await clicar(quarta);
    controle.expectNone(req => req.url === `${API}/appointments`);

    expect(urlAtual()).toBe('/agenda?visao=mes&dia=2026-11-04');
    expect(visoes()[2].getAttribute('aria-pressed')).toBe('true');
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('novembro de 2026');
    expect(quarta.getAttribute('aria-pressed')).toBe('true');
    expect(tela.querySelector('.agenda__titulo-do-dia')?.textContent).toBe('Agendamentos de qua, 04/11');
    expect(badges()).toEqual(['Realizado']);
    expect(document.activeElement).toBe(tela.querySelector('.agenda__titulo-do-dia'));
  });

  it('no Mês, o dia sem agendamento mostra o aviso vazio embaixo da grade', async () => {
    await abrirNaRota('medico', '/agenda?visao=mes');
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    await clicar(Array.from(tela.querySelectorAll<HTMLButtonElement>('.mes__grade .mes__dia'))[19]);

    expect(tela.querySelector('.agenda__vazio')?.textContent).toBe('Nenhum agendamento em sex, 20/11.');
    expect(tela.querySelector('app-appointment-card')).toBeNull();
  });

  it.each([
    ['dia', 'Próximo dia', 3, '2026-11-02', '2026-11-08', 'sex, 06/11', 'Dia'],
    ['semana', 'Próxima semana', 1, '2026-11-02', '2026-11-08', '02/11 a 08/11', 'Semana'],
    ['mes', 'Próximo mês', 1, '2026-11-01', '2026-11-30', 'novembro de 2026', 'Mês']
  ] as const)(
    'na visão %s, Hoje é ação: nunca fica desligado e volta a hoje sem trocar a visão',
    async (visao, seta, toques, inicio, fim, rotulo, nomeDaVisao) => {
      await abrirNaRota('medico', `/agenda?visao=${visao}`);
      await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

      expect([botao('Hoje').disabled, botao('Hoje').getAttribute('aria-pressed')]).toEqual([false, null]);
      for (let toque = 0; toque < toques; toque++) {
        await clicar(tela.querySelector<HTMLButtonElement>(`[aria-label="${seta}"]`)!);
      }
      await responder(pedidoDaSemana(`${API}/appointments`), []);
      expect([botao('Hoje').disabled, botao('Hoje').getAttribute('aria-pressed')]).toEqual([false, null]);

      await clicar(botao('Hoje'));
      const pedido = pedidoDaSemana(`${API}/appointments`);

      expect(periodoPedido(pedido)).toEqual([inicio, fim]);
      await responder(pedido, SEMANA);
      expect(visoes().find(item => item.getAttribute('aria-pressed') === 'true')?.textContent?.trim()).toBe(nomeDaVisao);
      expect(tela.querySelector('.agenda__dia')?.textContent).toBe(rotulo);
      expect(urlAtual()).toBe(visao === 'dia' ? '/agenda' : `/agenda?visao=${visao}`);
      expect([botao('Hoje').disabled, botao('Hoje').getAttribute('aria-pressed')]).toEqual([false, null]);
    }
  );

  it('o dia e a visão vão juntos para a URL, e reabrir a URL volta à mesma tela', async () => {
    await abrirNaRota('medico', '/agenda');
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    await clicar(Array.from(tela.querySelectorAll<HTMLButtonElement>('.faixa__dia'))[2]);
    expect(urlAtual()).toBe('/agenda?dia=2026-11-04');
    await clicar(visoes()[1]);
    expect(urlAtual()).toBe('/agenda?dia=2026-11-04&visao=semana');
    await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Próxima semana"]')!);
    await responder(pedidoDaSemana(`${API}/appointments`), []);
    const url = urlAtual();

    expect(url).toBe('/agenda?dia=2026-11-11&visao=semana');
    controle.verify();
    fixture.destroy();
    TestBed.resetTestingModule();
    await abrirNaRota('medico', url);
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect(periodoPedido(pedido)).toEqual(['2026-11-09', '2026-11-15']);
    await responder(pedido, []);
    expect(visoes()[1].getAttribute('aria-pressed')).toBe('true');
    expect(tela.querySelector('.agenda__titulo-do-dia')?.textContent).toBe('Agendamentos de qua, 11/11');
  });

  it('o paciente leva só o dia para a URL, sem visão', async () => {
    await abrirNaRota('paciente', '/agenda');
    await responder(pedidoDaSemana(`${API}/me/appointments`), SEMANA);

    await clicar(Array.from(tela.querySelectorAll<HTMLButtonElement>('.faixa__dia'))[2]);

    expect(urlAtual()).toBe('/agenda?dia=2026-11-04');
  });

  it.each([
    ['medico', ['agenda__cabecalho', 'agenda__barra']],
    ['recepcionista', ['agenda__cabecalho', 'agenda__acao', 'agenda__filtros', 'agenda__barra']],
    ['paciente', ['agenda__cabecalho', 'agenda__acao', 'agenda__barra']]
  ] as const)('o %s vê a organização padrão: título, ação principal e filtros, nessa ordem', async (role, blocos) => {
    abrir(role);
    if (role === 'recepcionista') controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await responder(pedidoDaSemana(`${API}/${role === 'paciente' ? 'me/' : ''}appointments`), []);
    const nomes: readonly string[] = blocos;
    const ordem = Array.from(tela.querySelector('.agenda')!.children)
      .map(filho => nomes.find(bloco => filho.classList.contains(bloco)))
      .filter(bloco => bloco !== undefined);

    expect(ordem).toEqual(blocos);
    expect(tela.querySelector('.agenda__cabecalho .agenda__agendar, .agenda__cabecalho select')).toBeNull();
  });

  it('a recepção no Mês vê um médico por vez, e sem médico o aviso fala do mês', async () => {
    await abrirNaRota('recepcionista', '/agenda?visao=mes');
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await fixture.whenStable();
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect(periodoPedido(pedido)).toEqual(['2026-11-01', '2026-11-30']);
    expect(pedido.request.params.get('medico_id')).toBe('3');
    await responder(pedido, []);
    expect(opcoesDoMedico()).not.toContain('Todos os médicos');
    fixture.destroy();

    fixture = TestBed.createComponent(AgendaComponent);
    tela = fixture.nativeElement as HTMLElement;
    fixture.componentInstance.visao.set('mes');
    fixture.detectChanges();
    controle.expectOne(`${API}/doctors`).flush([]);
    await fixture.whenStable();

    controle.expectNone(req => req.url === `${API}/appointments`);
    expect(tela.querySelector('.agenda__estado')?.textContent?.trim()).toBe('Nenhum médico cadastrado para mostrar o mês.');
  });
});
