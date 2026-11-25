import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { Router, provideRouter } from '@angular/router';
import { AgendarComponent, especialidadesDosMedicos } from './agendar.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { MENSAGEM_SEM_PRONTUARIO } from '../../services/me.service';
import { Appointment } from '../../models/appointment.model';
import { UsuarioSessao } from '../../models/auth.model';
import { HorarioLivre, Medico } from '../../models/doctor.model';
import { Papel } from '../../models/enums';
import { ESTADO_DO_AGENDAR } from '../../utils/volta-da-agenda';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const AGORA = new Date(2026, 10, 6, 8, 0);

const MEDICOS: Medico[] = [
  { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral', specialty_nome: 'Clínica Geral' },
  { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia', specialty_nome: 'Cardiologia' },
  { id: 5, name: 'Dra. Rita Alves', specialty: 'clinica_geral', specialty_nome: 'Clínica Geral' }
];

const ENCONTRADOS = [
  { id: 9, name: 'Ana Souza' },
  { id: 12, name: 'Ana Beatriz Lima' }
];

function horario(dia: number, hora: number, minuto: number): HorarioLivre {
  return { inicio: new Date(2026, 10, dia, hora, minuto).toISOString(), fim: new Date(2026, 10, dia, hora, minuto + 30).toISOString() };
}

const HORARIOS = [horario(6, 9, 0), horario(6, 9, 30), horario(6, 14, 30)];

function usuario(role: Papel, patientId: number | null = 9): UsuarioSessao {
  return { id: 7, name: 'Conta de teste', email: `${role}@medvoice.local`, role, specialty: null, patient_id: role === 'paciente' ? patientId : null };
}

function agendado(inicio: string, mudancas: Partial<Appointment> = {}): Appointment {
  return {
    id: 50,
    inicio,
    fim: new Date(new Date(inicio).getTime() + 30 * 60_000).toISOString(),
    status: 'agendado',
    origem: 'paciente',
    medico_id: 3,
    medico_nome: 'Dra. Helena Martins',
    medico_especialidade: 'clinica_geral', medico_especialidade_nome: 'Clínica Geral',
    paciente_id: 9,
    paciente_nome: 'Ana Souza',
    consultation_id: null,
    ...mudancas
  };
}

describe('AgendarComponent', () => {
  let fixture: ComponentFixture<AgendarComponent>;
  let controle: HttpTestingController;
  let tela: HTMLElement;

  async function abrir(role: Papel, patientId: number | null = 9, estado: unknown = null, agora: Date = AGORA): Promise<void> {
    vi.useFakeTimers({ now: agora, toFake: ['Date', 'setInterval', 'clearInterval'] });
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: usuario(role, patientId) }));
    TestBed.configureTestingModule({
      imports: [AgendarComponent],
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    if (estado !== null) TestBed.inject(Location).replaceState('/agendar', '', estado);
    fixture = TestBed.createComponent(AgendarComponent);
    tela = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  afterEach(() => {
    controle.verify();
    fixture.destroy();
    sessionStorage.clear();
    vi.useRealTimers();
  });

  function navegar(): ReturnType<typeof vi.spyOn> {
    return vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  }

  function modal(): HTMLElement | null {
    return tela.querySelector<HTMLElement>('app-confirmacao-modal');
  }

  function linhasDoModal(): string[][] {
    return Array.from(tela.querySelectorAll('.confirmacao__linha')).map(linha => [linha.querySelector('dt')?.textContent ?? '', linha.querySelector('dd')?.textContent ?? '']);
  }

  function botaoDoModal(texto: string): HTMLButtonElement {
    return Array.from(tela.querySelectorAll<HTMLButtonElement>('app-confirmacao-modal button')).find(botao => botao.textContent?.trim() === texto)!;
  }

  async function pedirConfirmacao(): Promise<void> {
    await clicar(tela.querySelector<HTMLButtonElement>('.passo--resumo .mv-botao--primario')!);
  }

  async function carregarComo(role: 'paciente' | 'recepcionista', estado: unknown = null, agora: Date = AGORA): Promise<void> {
    await abrir(role, 9, estado, agora);
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await fixture.whenStable();
  }

  function botoes(seletor: string): HTMLButtonElement[] {
    return Array.from(tela.querySelectorAll<HTMLButtonElement>(seletor));
  }

  function textos(seletor: string): string[] {
    return botoes(seletor).map(elemento => elemento.textContent?.replace(/\s+/g, ' ').trim() ?? '');
  }

  async function clicar(elemento: HTMLElement): Promise<void> {
    elemento.click();
    await fixture.whenStable();
  }

  function pedidoDeHorarios(dia: string): TestRequest {
    const pedido = controle.expectOne(req => req.url === `${API}/doctors/3/free-slots`);
    expect(pedido.request.params.get('data')).toBe(dia);
    return pedido;
  }

  async function ateOHorario(): Promise<void> {
    await clicar(botoes('.chip').find(chip => chip.textContent?.trim() === 'Clínica Geral')!);
    await clicar(botoes('.medico')[0]);
    pedidoDeHorarios('2026-11-06').flush(HORARIOS);
    await fixture.whenStable();
    await clicar(botoes('.horarios__chip')[2]);
  }

  it('o paciente escolhe entre as especialidades que têm médico, sem seletor de paciente', async () => {
    await carregarComo('paciente');

    expect(tela.querySelector('h1')?.textContent).toBe('Agendar minha consulta');
    expect(textos('.chip')).toEqual(['Cardiologia', 'Clínica Geral']);
    expect(tela.querySelector('app-busca-de-paciente, .passo__selo')).toBeNull();
    expect(tela.querySelector('.medico')).toBeNull();
  });

  it('a especialidade filtra os médicos, e o médico abre o dia de hoje com os horários livres', async () => {
    await carregarComo('paciente');

    await clicar(botoes('.chip')[1]);
    expect(textos('.medico strong')).toEqual(['Dra. Helena Martins', 'Dra. Rita Alves']);
    expect(textos('.medico span')).toEqual(['Clínica Geral', 'Clínica Geral']);

    await clicar(botoes('.medico')[0]);
    pedidoDeHorarios('2026-11-06').flush(HORARIOS);
    await fixture.whenStable();

    expect(textos('.horarios__chip')).toEqual(['09:00', '09:30', '14:30']);
    expect(tela.querySelector('.passo--resumo')).toBeNull();
  });

  it('Confirmar agendamento só abre o modal com os dados; o Agendar dele grava pelo /me e leva à agenda no dia', async () => {
    await carregarComo('paciente');
    await ateOHorario();
    const navegacao = navegar();

    expect(tela.querySelector('.passo--resumo p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('sex, 06/11 às 14:30 com Dra. Helena Martins.');
    await pedirConfirmacao();
    controle.expectNone(`${API}/me/appointments`);

    expect(modal()).toBeTruthy();
    expect(tela.querySelector('[role="dialog"] h3')?.textContent).toBe('Confirme o agendamento');
    expect(linhasDoModal()).toEqual([
      ['Especialidade', 'Clínica Geral'],
      ['Médico', 'Dra. Helena Martins'],
      ['Dia', 'sex, 06/11'],
      ['Horário', '14:30']
    ]);
    expect(document.activeElement).toBe(botaoDoModal('Voltar e alterar'));

    await clicar(botaoDoModal('Agendar'));
    const pedido = controle.expectOne(`${API}/me/appointments`);
    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toEqual({ medico_id: 3, inicio: HORARIOS[2].inicio });
    expect(botaoDoModal('Agendando...').disabled).toBe(true);
    pedido.flush(agendado(HORARIOS[2].inicio), { status: 201, statusText: 'Created' });
    await fixture.whenStable();

    expect(navegacao).toHaveBeenCalledWith(['/agenda'], {
      queryParams: { dia: '2026-11-06' },
      state: { [ESTADO_DO_AGENDAR]: { agendado: 50, voltarPara: null } }
    });
  });

  it('Voltar e alterar e o Esc fecham o modal sem gravar, e o foco volta ao Confirmar agendamento', async () => {
    await carregarComo('paciente');
    await ateOHorario();

    await pedirConfirmacao();
    await clicar(botaoDoModal('Voltar e alterar'));
    expect(modal()).toBeNull();
    expect(document.activeElement).toBe(tela.querySelector('.passo--resumo .mv-botao--primario'));

    await pedirConfirmacao();
    tela.querySelector('.modal-overlay')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(modal()).toBeNull();
    controle.expectNone(`${API}/me/appointments`);
  });

  it('enquanto grava, o Esc não fecha o modal', async () => {
    await carregarComo('paciente');
    await ateOHorario();
    navegar();

    await pedirConfirmacao();
    await clicar(botaoDoModal('Agendar'));
    tela.querySelector('.modal-overlay')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(modal()).toBeTruthy();
    controle.expectOne(`${API}/me/appointments`).flush(agendado(HORARIOS[2].inicio), { status: 201, statusText: 'Created' });
  });

  it('o endereço da agenda de origem segue adiante para o Voltar', async () => {
    await carregarComo('paciente', { [ESTADO_DO_AGENDAR]: { agendado: null, voltarPara: '/agenda?visao=mes&dia=2026-11-20' } });
    await ateOHorario();
    const navegacao = navegar();

    await pedirConfirmacao();
    await clicar(botaoDoModal('Agendar'));
    controle.expectOne(`${API}/me/appointments`).flush(agendado(HORARIOS[2].inicio), { status: 201, statusText: 'Created' });
    await fixture.whenStable();

    expect(navegacao).toHaveBeenCalledWith(['/agenda'], {
      queryParams: { dia: '2026-11-06' },
      state: { [ESTADO_DO_AGENDAR]: { agendado: 50, voltarPara: '/agenda?visao=mes&dia=2026-11-20' } }
    });
  });

  it('um destino de Voltar fora da agenda não passa adiante', async () => {
    await carregarComo('paciente', { [ESTADO_DO_AGENDAR]: { agendado: null, voltarPara: 'https://exemplo.test/agenda' } });
    await ateOHorario();
    const navegacao = navegar();

    await pedirConfirmacao();
    await clicar(botaoDoModal('Agendar'));
    controle.expectOne(`${API}/me/appointments`).flush(agendado(HORARIOS[2].inicio), { status: 201, statusText: 'Created' });
    await fixture.whenStable();

    expect(navegacao).toHaveBeenCalledWith(['/agenda'], expect.objectContaining({ state: { [ESTADO_DO_AGENDAR]: { agendado: 50, voltarPara: null } } }));
  });

  it('quem perde a corrida pelo horário vê o motivo e a lista recarrega sozinha', async () => {
    await carregarComo('paciente');
    await ateOHorario();

    await pedirConfirmacao();
    await clicar(botaoDoModal('Agendar'));
    controle
      .expectOne(`${API}/me/appointments`)
      .flush({ detail: 'Esse horário acabou de ser ocupado.' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(modal()).toBeNull();
    expect(tela.querySelector('.agendar__aviso')?.textContent?.trim()).toBe('Esse horário acabou de ser ocupado.');
    expect(document.activeElement).toBe(tela.querySelector('.agendar__aviso'));
    expect(tela.querySelector('.passo--resumo')).toBeNull();
    pedidoDeHorarios('2026-11-06').flush(HORARIOS.slice(0, 2));
    await fixture.whenStable();
    expect(textos('.horarios__chip')).toEqual(['09:00', '09:30']);
  });

  function campoDaBusca(): HTMLInputElement {
    return tela.querySelector<HTMLInputElement>('app-busca-de-paciente input')!;
  }

  async function buscarEEscolher(termo: string): Promise<void> {
    campoDaBusca().focus();
    campoDaBusca().value = termo;
    campoDaBusca().dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(300);
    const busca = controle.expectOne(req => req.url === `${API}/patients/busca`);
    expect([busca.request.params.get('termo'), busca.request.params.get('limit')]).toEqual([termo, '8']);
    busca.flush({ total: ENCONTRADOS.length, resultados: ENCONTRADOS });
    await fixture.whenStable();
    campoDaBusca().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    campoDaBusca().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await fixture.whenStable();
  }

  it('a recepcionista busca o paciente pelo nome, sem carregar a lista, e agenda pelo /appointments com o id dele', async () => {
    await carregarComo('recepcionista');
    controle.expectNone(`${API}/patients`);

    expect(tela.querySelector('h1')?.textContent).toBe('Agendar consulta');
    expect(tela.querySelector('app-busca-de-paciente label')?.textContent).toBe('Paciente');
    expect(tela.querySelector('app-busca-de-paciente label')?.classList).toContain('busca__rotulo--oculto');

    await ateOHorario();
    expect(tela.querySelector('.passo__pendente')?.textContent).toBe('Escolha o paciente para confirmar.');
    expect(botoes('.passo--resumo .mv-botao--primario')[0].disabled).toBe(true);

    await buscarEEscolher('Ana');
    expect(tela.querySelector('app-busca-de-paciente')).toBeNull();
    expect(tela.querySelector('.passo__nome')?.textContent).toBe('Ana Souza');
    expect(document.activeElement).toBe(tela.querySelector('.passo__limpar'));
    expect(tela.querySelector('.passo__limpar')?.getAttribute('aria-label')).toBe('Trocar o paciente: Ana Souza');
    expect(tela.querySelector('.passo__pendente')).toBeNull();
    expect(tela.querySelector('.passo--resumo p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('sex, 06/11 às 14:30 com Dra. Helena Martins para Ana Souza.');

    const navegacao = navegar();
    await pedirConfirmacao();
    expect(linhasDoModal()[0]).toEqual(['Paciente', 'Ana Souza']);
    await clicar(botaoDoModal('Agendar'));
    const pedido = controle.expectOne(`${API}/appointments`);
    expect(pedido.request.body).toEqual({ medico_id: 3, paciente_id: 9, inicio: HORARIOS[2].inicio });
    pedido.flush(agendado(HORARIOS[2].inicio, { origem: 'recepcao' }), { status: 201, statusText: 'Created' });
    await fixture.whenStable();

    expect(navegacao).toHaveBeenCalledWith(['/agenda'], expect.objectContaining({ queryParams: { dia: '2026-11-06' } }));
  });

  it('trocar o paciente volta à busca, com o foco nela, e o Confirmar volta a pedir o paciente', async () => {
    await carregarComo('recepcionista');
    await ateOHorario();
    await buscarEEscolher('Ana');

    await clicar(tela.querySelector<HTMLButtonElement>('.passo__limpar')!);

    expect(tela.querySelector('.passo__selo')).toBeNull();
    expect(document.activeElement).toBe(campoDaBusca());
    expect(tela.querySelector('.passo__pendente')?.textContent).toBe('Escolha o paciente para confirmar.');
    expect(botoes('.passo--resumo .mv-botao--primario')[0].disabled).toBe(true);
    expect(tela.querySelector('.passo--resumo p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('sex, 06/11 às 14:30 com Dra. Helena Martins.');
  });

  it('trocar a especialidade desfaz o médico, o dia e o horário escolhidos', async () => {
    await carregarComo('paciente');
    await ateOHorario();

    await clicar(botoes('.chip')[0]);

    expect(textos('.medico strong')).toEqual(['Dr. Paulo Lima']);
    expect(botoes('.medico').some(medico => medico.classList.contains('is-selecionado'))).toBe(false);
    expect(tela.querySelector('app-faixa-de-dias')).toBeNull();
    expect(tela.querySelector('.passo--resumo')).toBeNull();
  });

  it('a semana não volta antes da atual, avança e o dia escolhido pede os horários dele', async () => {
    await carregarComo('paciente');
    await clicar(botoes('.chip')[1]);
    await clicar(botoes('.medico')[0]);
    pedidoDeHorarios('2026-11-06').flush([]);
    await fixture.whenStable();

    expect(tela.querySelector<HTMLButtonElement>('[aria-label="Semana anterior"]')!.disabled).toBe(true);
    await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Próxima semana"]')!);
    expect(tela.querySelector('.passo__navegacao span')?.textContent).toBe('seg, 09/11 a dom, 15/11');

    await clicar(botoes('.faixa__dia')[2]);
    pedidoDeHorarios('2026-11-11').flush([]);
    await fixture.whenStable();
    expect(textos('.passo h2')).toContain('Horário · qua, 11/11');
  });

  async function ateODia(): Promise<void> {
    await clicar(botoes('.chip').find(chip => chip.textContent?.trim() === 'Clínica Geral')!);
    await clicar(botoes('.medico')[0]);
    pedidoDeHorarios('2026-11-06').flush([]);
    await fixture.whenStable();
  }

  function seta(rotulo: string): HTMLButtonElement {
    return tela.querySelector<HTMLButtonElement>(`[aria-label="${rotulo}"]`)!;
  }

  async function visao(rotulo: 'Dia' | 'Semana' | 'Mês'): Promise<void> {
    await clicar(botoes('.passo__visao').find(botao => botao.textContent?.trim() === rotulo)!);
  }

  function navegacao(): string {
    return tela.querySelector('.passo__navegacao span')?.textContent ?? '';
  }

  function tituloDoHorario(): string | undefined {
    return textos('.passo h2').find(titulo => titulo.startsWith('Horário'));
  }

  it('o passo do dia abre na Semana, com Dia e Mês ao lado, e os dias que já passaram desabilitados', async () => {
    await carregarComo('paciente');
    await ateODia();

    expect(textos('.passo__visao')).toEqual(['Dia', 'Semana', 'Mês']);
    expect(botoes('.passo__visao').map(botao => botao.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    expect(botoes('.faixa__dia').map(dia => dia.disabled)).toEqual([true, true, true, true, false, false, false]);
    expect(botoes('.faixa__dia')[3].getAttribute('aria-label')).toContain('já passou');
    expect(botoes('.faixa__dia')[4].getAttribute('aria-pressed')).toBe('true');
  });

  it('no Dia, as setas andam um dia e não voltam antes de hoje', async () => {
    await carregarComo('paciente');
    await ateODia();
    await visao('Dia');

    expect(tela.querySelector('app-faixa-de-dias, app-calendario-do-mes')).toBeNull();
    expect(navegacao()).toBe('sex, 06/11');
    expect(seta('Dia anterior').disabled).toBe(true);

    await clicar(seta('Próximo dia'));
    pedidoDeHorarios('2026-11-07').flush([]);
    await fixture.whenStable();
    expect(navegacao()).toBe('sáb, 07/11');
    expect(tituloDoHorario()).toBe('Horário · sáb, 07/11');
    expect(seta('Dia anterior').disabled).toBe(false);

    await clicar(seta('Dia anterior'));
    pedidoDeHorarios('2026-11-06').flush([]);
    await fixture.whenStable();
    expect(navegacao()).toBe('sex, 06/11');
    expect(seta('Dia anterior').disabled).toBe(true);
  });

  it('no Mês, o calendário desabilita os dias passados e as setas andam por mês, sem voltar antes do atual', async () => {
    await carregarComo('paciente');
    await ateODia();
    await visao('Mês');

    expect(navegacao()).toBe('novembro de 2026');
    expect(botoes('.calendario__dia').filter(dia => dia.disabled).map(dia => dia.textContent?.trim())).toEqual(['1', '2', '3', '4', '5']);
    expect(botoes('.calendario__dia')[5].getAttribute('aria-pressed')).toBe('true');
    expect(botoes('.calendario__dia')[5].getAttribute('aria-current')).toBe('date');
    expect(seta('Mês anterior').disabled).toBe(true);
    fixture.componentInstance.mesAnterior();
    await fixture.whenStable();
    expect(navegacao()).toBe('novembro de 2026');

    await clicar(seta('Próximo mês'));
    expect(navegacao()).toBe('dezembro de 2026');
    expect(botoes('.calendario__dia').some(dia => dia.disabled)).toBe(false);
    expect(seta('Mês anterior').disabled).toBe(false);

    await clicar(botoes('.calendario__dia')[8]);
    pedidoDeHorarios('2026-12-09').flush([]);
    await fixture.whenStable();
    expect(tituloDoHorario()).toBe('Horário · qua, 09/12');

    await clicar(seta('Mês anterior'));
    expect(navegacao()).toBe('novembro de 2026');
    expect(seta('Mês anterior').disabled).toBe(true);
  });

  it('trocar de visão mantém o dia escolhido e mostra o período dele', async () => {
    await carregarComo('paciente');
    await ateODia();
    for (let vez = 0; vez < 5; vez++) await clicar(seta('Próxima semana'));
    await clicar(botoes('.faixa__dia')[2]);
    pedidoDeHorarios('2026-12-09').flush([]);
    await fixture.whenStable();

    await visao('Mês');
    expect(navegacao()).toBe('dezembro de 2026');
    expect(botoes('.calendario__dia')[8].getAttribute('aria-pressed')).toBe('true');

    await clicar(seta('Próximo mês'));
    expect(navegacao()).toBe('janeiro de 2027');

    await visao('Semana');
    expect(navegacao()).toBe('seg, 07/12 a dom, 13/12');
    expect(botoes('.faixa__dia')[2].getAttribute('aria-pressed')).toBe('true');

    await visao('Dia');
    expect(navegacao()).toBe('qua, 09/12');
    expect(tituloDoHorario()).toBe('Horário · qua, 09/12');
  });

  it('escolher um dia que já passou por outro caminho não muda o dia nem pede horários', async () => {
    await carregarComo('paciente');
    await ateODia();

    fixture.componentInstance.escolherDia('2026-11-05');
    await fixture.whenStable();

    controle.expectNone(req => req.url === `${API}/doctors/3/free-slots`);
    expect(tituloDoHorario()).toBe('Horário · sex, 06/11');
  });

  it('às 22 h, hoje é o dia do relógio local: continua escolhível, e ontem não', async () => {
    await carregarComo('paciente', null, new Date(2026, 10, 6, 22, 0));
    await ateODia();

    const [, , , quinta, sexta] = botoes('.faixa__dia');
    expect(sexta.disabled).toBe(false);
    expect(sexta.getAttribute('aria-pressed')).toBe('true');
    expect(quinta.disabled).toBe(true);
  });

  it('falha nos horários mostra Tentar novamente, que pede de novo', async () => {
    await carregarComo('paciente');
    await clicar(botoes('.chip')[1]);
    await clicar(botoes('.medico')[0]);
    pedidoDeHorarios('2026-11-06').flush({ detail: 'Erro' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(tela.querySelector('.passo__falha p')?.textContent).toBe('Não foi possível carregar os horários.');
    await clicar(tela.querySelector<HTMLButtonElement>('.passo__falha button')!);
    pedidoDeHorarios('2026-11-06').flush(HORARIOS);
    await fixture.whenStable();
    expect(textos('.horarios__chip')).toHaveLength(3);
  });

  it('paciente sem prontuário vê a orientação do portal, sem formulário e sem chamar o servidor', async () => {
    await abrir('paciente', null);

    expect(tela.querySelector('.agendar__estado')?.textContent?.trim()).toBe(MENSAGEM_SEM_PRONTUARIO);
    expect(tela.querySelector('.passo')).toBeNull();
    controle.expectNone(`${API}/doctors`);
  });

  it('um 403 ao agendar leva o paciente à mesma orientação', async () => {
    await carregarComo('paciente');
    await ateOHorario();

    await pedirConfirmacao();
    await clicar(botaoDoModal('Agendar'));
    controle.expectOne(`${API}/me/appointments`).flush({ detail: 'Sem ficha' }, { status: 403, statusText: 'Forbidden' });
    await fixture.whenStable();

    expect(tela.querySelector('.agendar__estado')?.textContent?.trim()).toBe(MENSAGEM_SEM_PRONTUARIO);
    expect(tela.querySelector('.passo')).toBeNull();
  });

  it('as especialidades vêm dos médicos ativos: uma por código, com o nome do servidor e na ordem do nome', () => {
    expect(especialidadesDosMedicos([
      { id: 1, name: 'Dr. Caio Prado', specialty: 'cardiologia', specialty_nome: 'Saúde do Coração' },
      { id: 2, name: 'Dra. Helena Martins', specialty: 'clinica_geral', specialty_nome: 'Clínica Geral' },
      { id: 3, name: 'Dra. Lia Rocha', specialty: 'cardiologia', specialty_nome: 'Saúde do Coração' }
    ])).toEqual([
      { codigo: 'clinica_geral', nome: 'Clínica Geral' },
      { codigo: 'cardiologia', nome: 'Saúde do Coração' }
    ]);
    expect(especialidadesDosMedicos([])).toEqual([]);
  });

  it('a especialidade renomeada no servidor aparece pelo nome no chip, no médico e no modal, e filtra pelo código', async () => {
    await abrir('paciente');
    controle.expectOne(`${API}/doctors`).flush([
      { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral', specialty_nome: 'Medicina de Família' },
      { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia', specialty_nome: 'Cardiologia' }
    ]);
    await fixture.whenStable();

    expect(textos('.chip')).toEqual(['Cardiologia', 'Medicina de Família']);
    await clicar(botoes('.chip')[1]);
    expect(botoes('.chip')[1].getAttribute('aria-pressed')).toBe('true');
    expect(botoes('.chip')[0].getAttribute('aria-pressed')).toBe('false');
    expect(textos('.medico strong')).toEqual(['Dra. Helena Martins']);
    expect(textos('.medico span')).toEqual(['Medicina de Família']);

    await clicar(botoes('.medico')[0]);
    pedidoDeHorarios('2026-11-06').flush(HORARIOS);
    await fixture.whenStable();
    await clicar(botoes('.horarios__chip')[0]);
    await pedirConfirmacao();
    expect(linhasDoModal()[0]).toEqual(['Especialidade', 'Medicina de Família']);
    await clicar(botaoDoModal('Voltar e alterar'));
  });

  it('se os médicos não carregam, mostra o erro com Tentar novamente', async () => {
    await abrir('paciente');
    controle.expectOne(`${API}/doctors`).flush({ detail: 'Erro' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(tela.querySelector('.agendar__estado p')?.textContent).toBe('Não foi possível carregar os médicos.');
    await clicar(tela.querySelector<HTMLButtonElement>('.agendar__estado button')!);
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await fixture.whenStable();
    expect(textos('.chip')).toEqual(['Cardiologia', 'Clínica Geral']);
  });
});
