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
import { ESTADO_DO_AGENDAR, EstadoDoAgendar } from '../../utils/volta-da-agenda';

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
    medico_especialidade: 'clinica_geral', medico_especialidade_nome: 'Clínica Geral',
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

  let agenda: AgendaComponent;

  async function abrirNaRota(role: Papel, url: string, chegada: EstadoDoAgendar | null = null): Promise<void> {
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
    if (chegada === null) {
      await harness.navigateByUrl(url, AgendaComponent);
    } else {
      await TestBed.inject(Router).navigateByUrl(url, { state: { [ESTADO_DO_AGENDAR]: chegada } });
      await harness.fixture.whenStable();
    }
    fixture = harness.fixture as unknown as ComponentFixture<AgendaComponent>;
    tela = harness.routeNativeElement as HTMLElement;
    agenda = harness.routeDebugElement!.componentInstance as AgendaComponent;
  }

  function urlAtual(): string {
    return TestBed.inject(Router).url;
  }

  function visoes(): HTMLButtonElement[] {
    return Array.from(tela.querySelectorAll<HTMLButtonElement>('.agenda__visao'));
  }

  function opcoesDoMedico(): string[] {
    return Array.from(tela.querySelector<HTMLSelectElement>('.agenda__medico select')!.options).map(opcao => opcao.textContent?.trim() ?? '');
  }

  const MEDICOS = [
    { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral', specialty_nome: 'Clínica Geral' },
    { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia', specialty_nome: 'Cardiologia' }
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
    expect(tela.querySelector('.agenda__medico')).toBeNull();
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
      { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral', specialty_nome: 'Clínica Geral' },
      { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia', specialty_nome: 'Cardiologia' }
    ]);
    await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

    const seletor = tela.querySelector<HTMLSelectElement>('.agenda__medico select')!;
    expect(Array.from(seletor.options).map(opcao => opcao.textContent?.trim())).toEqual([
      'Todos os médicos',
      'Dra. Helena Martins · Clínica Geral',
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
    expect(Array.from(tela.querySelectorAll('.semana__dia')[4].querySelectorAll('.semana__pessoa')).map(item => item.textContent?.trim())).toEqual([
      'Paciente 1',
      'Paciente 2',
      'Paciente 3'
    ]);
    expect(tela.querySelector('.semana__medico')).toBeNull();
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

  const DOIS_MEDICOS: Appointment[] = [
    agendamento(1, 6, 9, 0),
    agendamento(2, 6, 9, 0, { medico_id: 4, medico_nome: 'Dr. Paulo Lima', paciente_nome: 'Paciente 2' })
  ];

  function medicoSelecionado(): string {
    return tela.querySelector<HTMLSelectElement>('.agenda__medico select')!.value;
  }

  function nomesDosMedicosDaSemana(): string[] {
    return Array.from(tela.querySelectorAll('.semana__medico')).map(item => item.textContent?.trim() ?? '');
  }

  it('a recepção aberta na Semana pede todos os médicos sem esperar a lista e mostra o médico em cada item', async () => {
    await abrirNaRota('recepcionista', '/agenda?visao=semana');
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect(pedido.request.params.has('medico_id')).toBe(false);
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await responder(pedido, DOIS_MEDICOS);

    expect(opcoesDoMedico()).toEqual(['Todos os médicos', 'Dra. Helena Martins · Clínica Geral', 'Dr. Paulo Lima · Cardiologia']);
    expect(medicoSelecionado()).toBe('');
    const sexta = tela.querySelectorAll<HTMLElement>('app-agenda-semana .semana__dia')[4];
    expect(Array.from(sexta.querySelectorAll('.semana__pessoa')).map(item => item.textContent?.trim())).toEqual(['Paciente 1', 'Paciente 2']);
    expect(nomesDosMedicosDaSemana()).toEqual(['Dra. Helena Martins', 'Dr. Paulo Lima']);
  });

  it('trocar de visão nunca troca o médico: Todos continua em Todos e o escolhido continua escolhido', async () => {
    abrir('recepcionista');
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    const dia = pedidoDaSemana(`${API}/appointments`);
    expect(dia.request.params.has('medico_id')).toBe(false);
    await responder(dia, DOIS_MEDICOS);

    await clicar(visoes()[1]);
    controle.expectNone(req => req.url === `${API}/appointments`);
    expect(medicoSelecionado()).toBe('');
    expect(nomesDosMedicosDaSemana()).toEqual(['Dra. Helena Martins', 'Dr. Paulo Lima']);

    await clicar(visoes()[2]);
    const mes = pedidoDaSemana(`${API}/appointments`);
    expect(periodoPedido(mes)).toEqual(['2026-11-01', '2026-11-30']);
    expect(mes.request.params.has('medico_id')).toBe(false);
    await responder(mes, []);
    expect(medicoSelecionado()).toBe('');

    const seletor = tela.querySelector<HTMLSelectElement>('.agenda__medico select')!;
    seletor.value = '4';
    seletor.dispatchEvent(new Event('change'));
    const doMedico = pedidoDaSemana(`${API}/appointments`);
    expect(doMedico.request.params.get('medico_id')).toBe('4');
    await responder(doMedico, []);

    await clicar(visoes()[1]);
    const semanaDoMedico = pedidoDaSemana(`${API}/appointments`);
    expect(semanaDoMedico.request.params.get('medico_id')).toBe('4');
    await responder(semanaDoMedico, [DOIS_MEDICOS[1]]);
    expect(medicoSelecionado()).toBe('4');
    expect(tela.querySelectorAll('.semana__item')).toHaveLength(1);
    expect(nomesDosMedicosDaSemana()).toEqual([]);

    await clicar(visoes()[0]);
    controle.expectNone(req => req.url === `${API}/appointments`);
    expect(medicoSelecionado()).toBe('4');
  });

  it('a recepção sem médico cadastrado vê a Semana de todos, sem aviso no lugar da agenda', async () => {
    await abrirNaRota('recepcionista', '/agenda?visao=semana');
    controle.expectOne(`${API}/doctors`).flush([]);
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect(pedido.request.params.has('medico_id')).toBe(false);
    await responder(pedido, []);
    expect(opcoesDoMedico()).toEqual(['Todos os médicos']);
    expect(tela.querySelectorAll('.semana__dia')).toHaveLength(7);
  });

  it('se a lista de médicos falha, a Semana carrega mesmo assim, e o Tentar novamente da agenda pede os médicos de novo', async () => {
    await abrirNaRota('recepcionista', '/agenda?visao=semana');
    controle.expectOne(`${API}/doctors`).flush({ detail: 'Erro interno' }, { status: 500, statusText: 'Server Error' });
    await responder(pedidoDaSemana(`${API}/appointments`), DOIS_MEDICOS);

    expect(opcoesDoMedico()).toEqual(['Todos os médicos']);
    expect(nomesDosMedicosDaSemana()).toEqual(['Dra. Helena Martins', 'Dr. Paulo Lima']);
    expect(botao('Tentar novamente')).toBeUndefined();

    await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Próxima semana"]')!);
    pedidoDaSemana(`${API}/appointments`).flush({ detail: 'Erro interno' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(tela.querySelector('.agenda__estado p')?.textContent).toBe('Não foi possível carregar a agenda.');

    await clicar(botao('Tentar novamente'));
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    const denovo = pedidoDaSemana(`${API}/appointments`);
    expect(periodoPedido(denovo)).toEqual(['2026-11-09', '2026-11-15']);
    expect(denovo.request.params.has('medico_id')).toBe(false);
    await responder(denovo, []);
    expect(opcoesDoMedico()).toHaveLength(3);
  });

  it('o paciente abre na Dia, troca para a Semana sem novo pedido ao /me e vê com quem é cada consulta', async () => {
    await abrirNaRota('paciente', '/agenda');
    const pedido = pedidoDaSemana(`${API}/me/appointments`);
    expect([pedido.request.params.get('data_inicio'), pedido.request.params.get('data_fim')]).toEqual(['2026-11-02', '2026-11-08']);
    await responder(pedido, [...SEMANA, agendamento(5, 6, 11, 0, { medico_nome: 'Dr. Paulo Lima', paciente_nome: null })]);

    expect(visoes().map(item => [item.textContent, item.getAttribute('aria-pressed')])).toEqual([
      ['Dia', 'true'],
      ['Semana', 'false'],
      ['Mês', 'false']
    ]);
    expect(tela.querySelector('app-faixa-de-dias')).toBeTruthy();

    await clicar(visoes()[1]);

    const sexta = tela.querySelectorAll<HTMLElement>('app-agenda-semana .semana__dia')[4];
    expect(Array.from(sexta.querySelectorAll('.semana__pessoa')).map(item => item.textContent?.trim())).toEqual([
      'Dra. Helena Martins',
      'Dr. Paulo Lima',
      'Dra. Helena Martins',
      'Dra. Helena Martins'
    ]);
    expect(tela.querySelector('.semana__medico')).toBeNull();
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe('02/11 a 08/11');
    expect(urlAtual()).toBe('/agenda?visao=semana');
    expect(tela.querySelector('app-busca-de-paciente, .agenda__medico')).toBeNull();
  });

  it.each([
    ['/agenda?visao=mes&dia=2026-02-10&status=cancelado', ['2026-02-01', '2026-02-28'], 'fevereiro de 2026', ['2026-03-01', '2026-03-31']],
    ['/agenda?visao=mes&dia=2026-12-15&status=cancelado', ['2026-12-01', '2026-12-31'], 'dezembro de 2026', ['2027-01-01', '2027-01-31']]
  ])('o paciente no Mês (%s) pede ao /me só do dia 1 ao último, com a situação, e a seta anda um mês', async (url, mes, rotulo, seguinte) => {
    await abrirNaRota('paciente', url);
    const pedido = pedidoDaSemana(`${API}/me/appointments`);

    expect(periodoPedido(pedido)).toEqual(mes);
    expect(pedido.request.params.getAll('status')).toEqual(['cancelado']);
    expect(pedido.request.params.has('medico_id') || pedido.request.params.has('paciente_id')).toBe(false);
    await responder(pedido, []);
    expect(tela.querySelector('app-agenda-mes')).toBeTruthy();
    expect(tela.querySelector('.agenda__dia')?.textContent).toBe(rotulo);

    await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Próximo mês"]')!);
    const proximo = pedidoDaSemana(`${API}/me/appointments`);

    expect(periodoPedido(proximo)).toEqual(seguinte);
    await responder(proximo, []);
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

  it('o paciente leva o dia e a visão para a URL e para o Agendar, e tocar num dia do Mês mantém o Mês', async () => {
    await abrirNaRota('paciente', '/agenda');
    await responder(pedidoDaSemana(`${API}/me/appointments`), SEMANA);

    await clicar(visoes()[2]);
    const doMes = pedidoDaSemana(`${API}/me/appointments`);
    expect(periodoPedido(doMes)).toEqual(['2026-11-01', '2026-11-30']);
    await responder(doMes, SEMANA);
    expect(urlAtual()).toBe('/agenda?visao=mes');

    await clicar(tela.querySelectorAll<HTMLButtonElement>('.mes__dia')[3]);

    expect(TestBed.inject(Router).parseUrl(urlAtual()).queryParams).toEqual({ dia: '2026-11-04', visao: 'mes' });
    expect(visoes()[2].getAttribute('aria-pressed')).toBe('true');
    expect(tela.querySelector('.agenda__titulo-do-dia')?.textContent).toBe('Agendamentos de qua, 04/11');
    expect(agenda.estadoParaAgendar()[ESTADO_DO_AGENDAR].voltarPara).toBe('/agenda?dia=2026-11-04&visao=mes');
  });

  it.each([
    ['medico', ['agenda__cabecalho', 'agenda__filtros', 'agenda__barra']],
    ['recepcionista', ['agenda__cabecalho', 'agenda__acao', 'agenda__filtros', 'agenda__barra']],
    ['paciente', ['agenda__cabecalho', 'agenda__acao', 'agenda__filtros', 'agenda__barra']]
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

  describe('volta do agendamento', () => {
    it('chegando do agendar, a agenda abre na Dia do dia marcado, avisa, destaca o cartão novo e o Voltar leva à agenda de antes', async () => {
      await abrirNaRota('recepcionista', '/agenda?dia=2026-11-06', { agendado: 2, voltarPara: '/agenda?visao=mes&dia=2026-11-20' });
      controle.expectOne(`${API}/doctors`).flush(MEDICOS);
      const pedido = pedidoDaSemana(`${API}/appointments`);

      expect(pedido.request.params.get('data_inicio')).toBe('2026-11-02');
      await responder(pedido, SEMANA);
      const aviso = tela.querySelector<HTMLElement>('.agenda__agendado')!;

      expect(aviso.querySelector('p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Agendado: sex, 06/11 às 14:30 com Dra. Helena Martins para Paciente 2.');
      expect(aviso.getAttribute('role')).toBe('status');
      expect(document.activeElement).toBe(aviso);
      expect(visoes()[0].getAttribute('aria-pressed')).toBe('true');
      expect(tela.querySelectorAll('.agenda__novo')).toHaveLength(1);
      expect(tela.querySelector('.agenda__novo .agendamento__horario')?.textContent).toContain('14:30');

      await clicar(botao('Voltar'));
      const mes = pedidoDaSemana(`${API}/appointments`);

      expect(periodoPedido(mes)).toEqual(['2026-11-01', '2026-11-30']);
      await responder(mes, SEMANA);
      expect(urlAtual()).toBe('/agenda?dia=2026-11-20&visao=mes');
      expect(visoes()[2].getAttribute('aria-pressed')).toBe('true');
      expect(tela.querySelector('.agenda__titulo-do-dia')?.textContent).toBe('Agendamentos de sex, 20/11');
      expect(tela.querySelector('.agenda__agendado')).toBeNull();
      expect(document.activeElement).toBe(tela.querySelector('h1'));
    });

    it('o Voltar devolve também os filtros da agenda de origem', async () => {
      await abrirNaRota('recepcionista', '/agenda?dia=2026-11-06', { agendado: 2, voltarPara: '/agenda?paciente=9&status=faltou' });
      controle.expectOne(`${API}/doctors`).flush(MEDICOS);
      await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

      await clicar(botao('Voltar'));
      controle.expectOne(`${API}/patients/9`).flush({ id: 9, name: 'Ana Souza' });
      const lista = controle.expectOne(req => req.url === `${API}/appointments` && req.params.has('paciente_id'));

      expect(lista.request.params.getAll('status')).toEqual(['faltou']);
      await responder(lista, []);
      expect(tela.querySelector('.agenda__nome-do-paciente')?.textContent).toBe('Ana Souza');
      expect(urlAtual()).toBe('/agenda?paciente=9&status=faltou');
    });

    it('o paciente lê o aviso sem o próprio nome, e sem destino de volta o Voltar leva à agenda', async () => {
      await abrirNaRota('paciente', '/agenda?dia=2026-11-06', { agendado: 1, voltarPara: null });
      await responder(pedidoDaSemana(`${API}/me/appointments`), SEMANA);

      expect(tela.querySelector('.agenda__agendado p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Agendado: sex, 06/11 às 09:00 com Dra. Helena Martins.');
      await clicar(botao('Voltar'));
      await responder(pedidoDaSemana(`${API}/me/appointments`), SEMANA);

      expect(urlAtual()).toBe('/agenda');
      expect(tela.querySelector('.agenda__dia')?.textContent).toBe('sex, 06/11');
      expect(tela.querySelector('.agenda__agendado')).toBeNull();
    });

    it('se o cartão novo não vier na lista, o aviso fica genérico', async () => {
      await abrirNaRota('medico', '/agenda?dia=2026-11-06', { agendado: 99, voltarPara: null });
      await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

      expect(tela.querySelector('.agenda__agendado p')?.textContent?.trim()).toBe('Agendamento criado.');
      expect(tela.querySelector('.agenda__novo')).toBeNull();
    });

    it('sem vir do agendar, não há aviso nem Voltar', async () => {
      await abrirNaRota('recepcionista', '/agenda');
      controle.expectOne(`${API}/doctors`).flush(MEDICOS);
      await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

      expect(tela.querySelector('.agenda__agendado')).toBeNull();
      expect(botao('Voltar')).toBeUndefined();
    });

    it('o Agendar consulta leva o endereço da tela de agora, com dia, visão e filtros, para o Voltar', async () => {
      await abrirNaRota('recepcionista', '/agenda?visao=semana&status=faltou');
      controle.expectOne(`${API}/doctors`).flush(MEDICOS);
      await responder(pedidoDaSemana(`${API}/appointments`), []);

      expect(agenda.estadoParaAgendar()).toEqual({ [ESTADO_DO_AGENDAR]: { agendado: null, voltarPara: '/agenda?visao=semana&status=faltou' } });
      await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Próxima semana"]')!);
      await responder(pedidoDaSemana(`${API}/appointments`), []);

      expect(agenda.estadoParaAgendar()).toEqual({
        [ESTADO_DO_AGENDAR]: { agendado: null, voltarPara: '/agenda?dia=2026-11-13&visao=semana&status=faltou' }
      });
    });
  });

  describe('filtros', () => {
    const ANA = { id: 9, name: 'Ana Souza' };

    function situacao(): HTMLSelectElement {
      return tela.querySelector<HTMLSelectElement>('.agenda__filtro select')!;
    }

    async function escolherSituacao(valor: string): Promise<void> {
      situacao().value = valor;
      situacao().dispatchEvent(new Event('change'));
      await fixture.whenStable();
    }

    function campoDaBusca(): HTMLInputElement {
      return tela.querySelector<HTMLInputElement>('app-busca-de-paciente input')!;
    }

    async function teclar(tecla: string): Promise<void> {
      campoDaBusca().dispatchEvent(new KeyboardEvent('keydown', { key: tecla, bubbles: true }));
      await fixture.whenStable();
    }

    async function buscarEEscolher(termo: string, resultados: { id: number; name: string }[]): Promise<void> {
      campoDaBusca().focus();
      campoDaBusca().value = termo;
      campoDaBusca().dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(300);
      const busca = controle.expectOne(req => req.url === `${API}/patients/busca`);
      expect([busca.request.params.get('termo'), busca.request.params.get('limit'), busca.request.params.get('offset')]).toEqual([termo, '8', '0']);
      busca.flush({ total: resultados.length, resultados });
      await fixture.whenStable();
      await teclar('ArrowDown');
      await teclar('Enter');
    }

    function pedidoDoPaciente(): TestRequest {
      return controle.expectOne(req => req.url === `${API}/appointments` && req.params.has('paciente_id'));
    }

    function datasDoHistorico(): string[] {
      return Array.from(tela.querySelectorAll('.agenda__data-do-grupo')).map(item => item.textContent?.trim() ?? '');
    }

    function historicoComMuitos(quantidade: number, primeiroId: number): Appointment[] {
      return Array.from({ length: quantidade }, (_, indice) => agendamento(primeiroId + indice, 1 + (indice % 28), 8 + (indice % 9), 0, { paciente_nome: 'Ana Souza' }));
    }

    it('a Situação vai como status no período, entra na URL e "Todas" tira o filtro', async () => {
      await abrirNaRota('medico', '/agenda');
      await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

      expect(Array.from(situacao().options).map(opcao => opcao.textContent?.trim())).toEqual([
        'Todas as situações', 'Agendado', 'Confirmado', 'Realizado', 'Cancelado', 'Faltou'
      ]);
      await escolherSituacao('faltou');
      const filtrado = pedidoDaSemana(`${API}/appointments`);

      expect(filtrado.request.params.getAll('status')).toEqual(['faltou']);
      expect(periodoPedido(filtrado)).toEqual(['2026-11-02', '2026-11-08']);
      expect(filtrado.request.params.has('paciente_id')).toBe(false);
      await responder(filtrado, []);
      expect(urlAtual()).toBe('/agenda?status=faltou');

      await escolherSituacao('');
      const semFiltro = pedidoDaSemana(`${API}/appointments`);

      expect(semFiltro.request.params.has('status')).toBe(false);
      await responder(semFiltro, SEMANA);
      expect(urlAtual()).toBe('/agenda');
    });

    it('o paciente logado filtra só a situação, pelo /me, e ignora ?paciente= na URL', async () => {
      await abrirNaRota('paciente', '/agenda?status=cancelado&paciente=12');
      const pedido = pedidoDaSemana(`${API}/me/appointments`);

      expect(pedido.request.params.getAll('status')).toEqual(['cancelado']);
      expect(pedido.request.params.has('paciente_id')).toBe(false);
      expect(periodoPedido(pedido)).toEqual(['2026-11-02', '2026-11-08']);
      await responder(pedido, []);
      controle.expectNone(req => req.url.includes('/patients'));
      expect(tela.querySelector('app-busca-de-paciente')).toBeNull();
      expect(situacao().value).toBe('cancelado');
    });

    it('o médico busca o paciente pelo nome, escolhe pelo teclado e a agenda vira a lista do paciente', async () => {
      await abrirNaRota('medico', '/agenda?visao=semana');
      await responder(pedidoDaSemana(`${API}/appointments`), SEMANA);

      await buscarEEscolher('an', [ANA, { id: 12, name: 'Ana Lima' }]);
      const pedido = pedidoDoPaciente();

      expect(pedido.request.params.get('paciente_id')).toBe('9');
      expect([pedido.request.params.get('limit'), pedido.request.params.get('offset')]).toEqual(['50', '0']);
      expect(pedido.request.params.has('data_inicio')).toBe(false);
      expect(pedido.request.params.has('data_fim')).toBe(false);
      expect(pedido.request.params.has('medico_id')).toBe(false);
      await responder(pedido, [agendamento(4, 4, 11, 0, { status: 'realizado', consultation_id: 40 }), agendamento(21, 20, 9, 0), agendamento(22, 20, 15, 0)]);

      expect(urlAtual()).toBe('/agenda?visao=semana&paciente=9');
      expect(tela.querySelector('.agenda__nome-do-paciente')?.textContent).toBe('Ana Souza');
      expect(datasDoHistorico()).toEqual(['sex, 20/11/2026', 'qua, 04/11/2026']);
      expect(horarios()).toEqual(['15:00 – 15:30', '09:00 – 09:30', '11:00 – 11:30']);
      expect(tela.querySelector('.agenda__dia')?.textContent).toBe('Lista do paciente: todo o histórico, do mais recente ao mais antigo');
      expect(tela.querySelector('.agenda__visoes')).toBeNull();
      expect(tela.querySelector('.agenda__navegacao')).toBeNull();
      expect(tela.querySelector('app-agenda-semana')).toBeNull();
      expect(tela.querySelector('app-faixa-de-dias')).toBeNull();
      expect(tela.querySelector('.agenda__mais')).toBeNull();
      expect(document.activeElement).toBe(tela.querySelector('.agenda__limpar'));
      expect(tela.querySelector('.agenda__limpar')?.getAttribute('aria-label')).toBe('Limpar o filtro de paciente: Ana Souza');
    });

    it('limpar o paciente volta à visão de antes, sem tirar a situação, e devolve o foco à busca', async () => {
      await abrirNaRota('medico', '/agenda?visao=semana&paciente=9&status=realizado');
      controle.expectOne(`${API}/patients/9`).flush(ANA);
      const lista = pedidoDoPaciente();

      expect(lista.request.params.getAll('status')).toEqual(['realizado']);
      await responder(lista, []);
      expect(tela.querySelector('.agenda__vazio')?.textContent).toBe('Nenhum agendamento deste paciente nessa situação.');

      await clicar(tela.querySelector<HTMLButtonElement>('.agenda__limpar')!);
      const semana = pedidoDaSemana(`${API}/appointments`);

      expect(periodoPedido(semana)).toEqual(['2026-11-02', '2026-11-08']);
      expect(semana.request.params.has('paciente_id')).toBe(false);
      expect(semana.request.params.getAll('status')).toEqual(['realizado']);
      await responder(semana, SEMANA);
      expect(urlAtual()).toBe('/agenda?visao=semana&status=realizado');
      expect(visoes()[1].getAttribute('aria-pressed')).toBe('true');
      expect(document.activeElement).toBe(campoDaBusca());
    });

    it('aberta com ?paciente= (o atalho do perfil), o nome vem do cadastro e a lista pede todo o histórico', async () => {
      await abrirNaRota('recepcionista', '/agenda?paciente=9&status=faltou');
      controle.expectOne(`${API}/doctors`).flush(MEDICOS);
      controle.expectOne(`${API}/patients/9`).flush(ANA);
      const lista = pedidoDoPaciente();

      expect(lista.request.params.getAll('status')).toEqual(['faltou']);
      await responder(lista, [agendamento(5, 3, 10, 0, { status: 'faltou' })]);
      expect(tela.querySelector('.agenda__nome-do-paciente')?.textContent).toBe('Ana Souza');
      expect(opcoesDoMedico()[0]).toBe('Todos os médicos');
      expect(botao('Marcar falta')).toBeUndefined();
    });

    it('a recepção com um médico escolhido manda o médico junto do paciente', async () => {
      await abrirNaRota('recepcionista', '/agenda');
      controle.expectOne(`${API}/doctors`).flush(MEDICOS);
      await responder(pedidoDaSemana(`${API}/appointments`), []);
      const medico = tela.querySelector<HTMLSelectElement>('.agenda__medico select')!;
      medico.value = '4';
      medico.dispatchEvent(new Event('change'));
      await responder(pedidoDaSemana(`${API}/appointments`), []);

      await buscarEEscolher('ana', [ANA]);
      const pedido = pedidoDoPaciente();

      expect(pedido.request.params.get('medico_id')).toBe('4');
      await responder(pedido, []);
    });

    it('paciente que não existe: aviso, o filtro sai da tela e da URL e a agenda volta ao período', async () => {
      await abrirNaRota('medico', '/agenda?paciente=77');
      await responder(pedidoDoPaciente(), []);
      controle.expectOne(`${API}/patients/77`).flush({ detail: 'Paciente não encontrado' }, { status: 404, statusText: 'Not Found' });
      await fixture.whenStable();
      const semana = pedidoDaSemana(`${API}/appointments`);

      expect(semana.request.params.has('paciente_id')).toBe(false);
      await responder(semana, SEMANA);
      expect(tela.querySelector('.agenda__aviso')?.textContent?.trim()).toBe('Paciente não encontrado. O filtro de paciente foi retirado.');
      expect(urlAtual()).toBe('/agenda');
      expect(tela.querySelector('app-busca-de-paciente')).toBeTruthy();
    });

    it.each(['abc', '0', '-3', '9.5'])('?paciente=%s inválido cai no padrão, sem erro e sem pedir o cadastro', async valor => {
      await abrirNaRota('medico', `/agenda?paciente=${valor}&status=desconhecido`);
      const pedido = pedidoDaSemana(`${API}/appointments`);

      expect(pedido.request.params.has('paciente_id')).toBe(false);
      expect(pedido.request.params.has('status')).toBe(false);
      await responder(pedido, []);
      controle.expectNone(req => req.url.includes('/patients'));
      expect(situacao().value).toBe('');
    });

    it('Carregar mais pede a página seguinte pelo offset e não repete cartão que já está na tela', async () => {
      await abrirNaRota('medico', '/agenda?paciente=9');
      controle.expectOne(`${API}/patients/9`).flush(ANA);
      await responder(pedidoDoPaciente(), historicoComMuitos(50, 100));

      expect(tela.querySelectorAll('app-appointment-card')).toHaveLength(50);
      await clicar(botao('Carregar mais'));
      expect(botao('Carregando...').disabled).toBe(true);
      const segunda = pedidoDoPaciente();

      expect([segunda.request.params.get('limit'), segunda.request.params.get('offset')]).toEqual(['50', '50']);
      await responder(segunda, [agendamento(149, 2, 7, 0), agendamento(200, 1, 7, 0), agendamento(201, 1, 6, 0)]);

      expect(tela.querySelectorAll('app-appointment-card')).toHaveLength(52);
      expect(tela.querySelector('.agenda__mais')).toBeNull();
    });

    it('se o Carregar mais falha, a lista fica, o aviso aparece e dá para tentar de novo', async () => {
      await abrirNaRota('medico', '/agenda?paciente=9');
      controle.expectOne(`${API}/patients/9`).flush(ANA);
      await responder(pedidoDoPaciente(), historicoComMuitos(50, 100));

      await clicar(botao('Carregar mais'));
      pedidoDoPaciente().flush({ detail: 'Erro interno' }, { status: 500, statusText: 'Server Error' });
      await fixture.whenStable();

      expect(tela.querySelectorAll('app-appointment-card')).toHaveLength(50);
      expect(tela.querySelector('.agenda__aviso')?.textContent?.trim()).toBe('Não foi possível carregar mais agendamentos. Tente novamente.');
      expect(botao('Carregar mais').disabled).toBe(false);
      await clicar(botao('Carregar mais'));
      expect(pedidoDoPaciente().request.params.get('offset')).toBe('50');
      controle.match(() => true).forEach(pedido => pedido.flush([]));
    });

    it('trocar o filtro enquanto a página seguinte chega descarta a página velha', async () => {
      await abrirNaRota('medico', '/agenda?paciente=9');
      controle.expectOne(`${API}/patients/9`).flush(ANA);
      await responder(pedidoDoPaciente(), historicoComMuitos(50, 100));

      await clicar(botao('Carregar mais'));
      const velha = pedidoDoPaciente();
      await escolherSituacao('faltou');
      const nova = pedidoDoPaciente();

      expect(velha.cancelled).toBe(true);
      expect(nova.request.params.get('offset')).toBe('0');
      await responder(nova, [agendamento(5, 3, 10, 0, { status: 'faltou' })]);
      expect(tela.querySelectorAll('app-appointment-card')).toHaveLength(1);
    });
  });

  it('a recepção no Mês, em Todos, soma no dia os agendamentos de todos os médicos', async () => {
    await abrirNaRota('recepcionista', '/agenda?visao=mes');
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    const pedido = pedidoDaSemana(`${API}/appointments`);

    expect(periodoPedido(pedido)).toEqual(['2026-11-01', '2026-11-30']);
    expect(pedido.request.params.has('medico_id')).toBe(false);
    await responder(pedido, DOIS_MEDICOS);

    expect(medicoSelecionado()).toBe('');
    expect(tela.querySelectorAll<HTMLElement>('.mes__grade .mes__dia')[5].getAttribute('aria-label')).toMatch(/^sex, 06\/11: 2 agendamentos/);
  });
});
