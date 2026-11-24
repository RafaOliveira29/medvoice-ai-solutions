import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { MENSAGEM_TROCA_DE_PESSOA, ReagendarComponent } from './reagendar.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { Appointment } from '../../models/appointment.model';
import { UsuarioSessao } from '../../models/auth.model';
import { HorarioLivre } from '../../models/doctor.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const AGORA = new Date(2026, 10, 6, 8, 0);

const RECEPCAO: UsuarioSessao = {
  id: 7,
  name: 'Conta de teste',
  email: 'recepcionista@medvoice.local',
  role: 'recepcionista',
  specialty: null,
  patient_id: null
};

@Component({ standalone: true, template: '<p>agenda</p>' })
class AgendaFalsaComponent {}

function instante(dia: number, hora: number, minuto = 0): string {
  return new Date(2026, 10, dia, hora, minuto).toISOString();
}

function horario(dia: number, hora: number, minuto: number): HorarioLivre {
  return { inicio: instante(dia, hora, minuto), fim: instante(dia, hora, minuto + 30) };
}

function agendamento(mudancas: Partial<Appointment> = {}): Appointment {
  return {
    id: 50,
    inicio: instante(9, 10, 0),
    fim: instante(9, 10, 30),
    status: 'confirmado',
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

describe('ReagendarComponent', () => {
  let harness: RouterTestingHarness;
  let controle: HttpTestingController;
  let tela: HTMLElement;

  async function abrir(url = '/agenda/50/reagendar'): Promise<void> {
    vi.useFakeTimers({ now: AGORA, toFake: ['Date'] });
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: RECEPCAO }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'agenda/:id/reagendar', component: ReagendarComponent },
          { path: 'agenda', component: AgendaFalsaComponent }
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, ReagendarComponent);
    tela = harness.routeNativeElement as HTMLElement;
  }

  afterEach(() => {
    try {
      controle.verify();
    } finally {
      sessionStorage.clear();
      vi.useRealTimers();
      TestBed.resetTestingModule();
    }
  });

  async function atualizar(): Promise<void> {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  function pedidoDoAgendamento(id = 50): TestRequest {
    return controle.expectOne(req => req.method === 'GET' && req.url === `${API}/appointments/${id}`);
  }

  function pedidoDeHorarios(dia: string): TestRequest {
    return controle.expectOne(
      req => req.method === 'GET' && req.url === `${API}/doctors/3/free-slots` && req.params.get('data') === dia
    );
  }

  async function carregado(dados: Appointment = agendamento()): Promise<void> {
    pedidoDoAgendamento().flush(dados);
    await atualizar();
  }

  async function prontoComHorarios(horarios: HorarioLivre[] = [horario(9, 9, 0), horario(9, 14, 30)]): Promise<void> {
    await abrir();
    await carregado();
    pedidoDeHorarios('2026-11-09').flush(horarios);
    await atualizar();
  }

  function texto(seletor: string): string {
    return tela.querySelector(seletor)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function textos(seletor: string): string[] {
    return Array.from(tela.querySelectorAll(seletor)).map(elemento => elemento.textContent?.replace(/\s+/g, ' ').trim() ?? '');
  }

  function linhas(seletor: string, raiz: ParentNode = tela): string[] {
    return Array.from(raiz.querySelectorAll(seletor)).map(
      linha => `${linha.querySelector('dt')?.textContent?.trim() ?? ''} ${linha.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''}`
    );
  }

  function botoes(seletor: string): HTMLButtonElement[] {
    return Array.from(tela.querySelectorAll<HTMLButtonElement>(seletor));
  }

  function botao(rotulo: string, raiz: ParentNode = tela): HTMLButtonElement {
    const achado = Array.from(raiz.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent?.trim() === rotulo);
    if (achado === undefined) throw new Error(`Botão "${rotulo}" não encontrado`);
    return achado;
  }

  function modal(): HTMLElement | null {
    return tela.querySelector<HTMLElement>('app-confirmacao-modal');
  }

  async function clicar(elemento: HTMLElement): Promise<void> {
    elemento.click();
    await atualizar();
  }

  async function escolherHorario(rotulo: string): Promise<void> {
    await clicar(botoes('.horarios__chip').find(chip => chip.textContent?.trim() === rotulo)!);
  }

  function navegar(): ReturnType<typeof vi.spyOn> {
    return vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  }

  describe('carregamento', () => {
    it('mostra o carregando e depois o atual só leitura, com a frase de trocar médico ou paciente', async () => {
      await abrir();
      expect(texto('[role="status"]')).toBe('Carregando o agendamento...');

      await carregado();

      expect(linhas('.atual__linha')).toEqual([
        'Dia seg, 09/11',
        'Horário 10:00 – 10:30',
        'Médico Dra. Helena Martins · Clínica Geral',
        'Paciente Ana Souza'
      ]);
      expect(texto('.passo__nota')).toBe(MENSAGEM_TROCA_DE_PESSOA);
      expect(MENSAGEM_TROCA_DE_PESSOA).toBe('Para trocar o médico ou o paciente, cancele e agende de novo.');
      pedidoDeHorarios('2026-11-09').flush([]);
    });

    it('paciente sem nome e médico sem especialidade aparecem sem quebrar', async () => {
      await abrir();
      await carregado(agendamento({ paciente_nome: null, medico_especialidade: null, medico_especialidade_nome: null }));

      expect(linhas('.atual__linha').slice(2)).toEqual(['Médico Dra. Helena Martins', 'Paciente —']);
      pedidoDeHorarios('2026-11-09').flush([]);
    });

    it('404 mostra "Agendamento não encontrado." com o link para a agenda, sem buscar horários', async () => {
      await abrir();
      pedidoDoAgendamento().flush({ detail: 'Agendamento não encontrado' }, { status: 404, statusText: 'Not Found' });
      await atualizar();

      expect(texto('[role="alert"] p')).toBe('Agendamento não encontrado.');
      expect(tela.querySelector('[role="alert"] a')?.getAttribute('href')).toBe('/agenda');
      expect(tela.querySelector('app-faixa-de-dias')).toBeNull();
    });

    it('id que não é número cai no não encontrado sem chamar o servidor', async () => {
      await abrir('/agenda/abc/reagendar');

      expect(texto('[role="alert"] p')).toBe('Agendamento não encontrado.');
    });

    it('falha ao carregar oferece "Tentar novamente", que busca de novo', async () => {
      await abrir();
      pedidoDoAgendamento().flush(null, { status: 500, statusText: 'Server Error' });
      await atualizar();

      expect(texto('[role="alert"] p')).toBe('Não foi possível carregar o agendamento.');
      await clicar(botao('Tentar novamente'));

      await carregado();
      expect(linhas('.atual__linha')[0]).toBe('Dia seg, 09/11');
      pedidoDeHorarios('2026-11-09').flush([]);
    });

    it('o Voltar leva à agenda no dia do agendamento atual', async () => {
      await abrir();
      await carregado();
      pedidoDeHorarios('2026-11-09').flush([]);

      expect(tela.querySelector('.reagendar__voltar')?.getAttribute('href')).toBe('/agenda?dia=2026-11-09');
    });
  });

  describe('não reagendável', () => {
    it.each([
      ['cancelado', 'cancelado'],
      ['faltou', 'faltou'],
      ['realizado', 'realizado']
    ] as const)('%s mostra o motivo e o link à agenda, sem a escolha', async (status, rotulo) => {
      await abrir();
      await carregado(agendamento({ status }));

      expect(texto('.reagendar__bloqueado p')).toBe(
        `Só um agendamento agendado ou confirmado pode ser reagendado; este está como ${rotulo}.`
      );
      expect(tela.querySelector('.reagendar__bloqueado a')?.getAttribute('href')).toBe('/agenda?dia=2026-11-09');
      expect(tela.querySelector('app-faixa-de-dias')).toBeNull();
    });

    it.each([
      ['no instante do fim', instante(6, 8, 0)],
      ['depois do fim', instante(6, 7, 59)]
    ])('agendado que terminou (%s) mostra que já terminou', async (_caso, fim) => {
      await abrir();
      await carregado(agendamento({ status: 'agendado', inicio: instante(6, 7, 30), fim }));

      expect(texto('.reagendar__bloqueado p')).toBe('Este agendamento já terminou e não pode mais ser reagendado.');
      expect(tela.querySelector('app-faixa-de-dias')).toBeNull();
    });
  });

  describe('escolha do dia e do horário', () => {
    it('abre na semana e no dia do agendamento, e não volta para antes da semana de hoje', async () => {
      await prontoComHorarios();

      expect(texto('.passo__semana span')).toBe('seg, 09/11 a dom, 15/11');
      expect(tela.querySelector('.faixa__dia.is-selecionado')?.getAttribute('aria-label')).toContain('09/11');
      expect(texto('#titulo-horario')).toBe('Novo horário · seg, 09/11');

      const anterior = tela.querySelector<HTMLButtonElement>('[aria-label="Semana anterior"]')!;
      expect(anterior.disabled).toBe(false);
      await clicar(anterior);
      expect(texto('.passo__semana span')).toBe('seg, 02/11 a dom, 08/11');
      expect(anterior.disabled).toBe(true);
    });

    it('na semana de hoje, os dias que já passaram ficam desabilitados', async () => {
      await prontoComHorarios();
      await clicar(tela.querySelector<HTMLButtonElement>('[aria-label="Semana anterior"]')!);

      expect(botoes('.faixa__dia').map(dia => dia.disabled)).toEqual([true, true, true, true, false, false, false]);
      expect(botoes('.faixa__dia')[3].getAttribute('aria-label')).toContain('já passou');
    });

    it('o agendamento que começou ontem e termina hoje abre em hoje', async () => {
      await abrir();
      await carregado(agendamento({ inicio: instante(5, 23, 30), fim: instante(6, 8, 30) }));

      pedidoDeHorarios('2026-11-06').flush([]);
      await atualizar();
      expect(texto('#titulo-horario')).toBe('Novo horário · sex, 06/11');
    });

    it('trocar o dia busca os horários livres do mesmo médico naquele dia e limpa o escolhido', async () => {
      await prontoComHorarios();
      await escolherHorario('14:30');

      await clicar(botoes('.faixa__dia')[2]);
      expect(texto('[role="status"]')).toBe('Carregando os horários...');
      pedidoDeHorarios('2026-11-11').flush([horario(11, 15, 0)]);
      await atualizar();

      expect(texto('#titulo-horario')).toBe('Novo horário · qua, 11/11');
      expect(textos('.horarios__chip')).toEqual(['15:00']);
      expect(tela.querySelector('#titulo-confirmar')).toBeNull();
    });

    it('dia sem horário livre avisa, e a falha oferece "Tentar novamente"', async () => {
      await prontoComHorarios([]);
      expect(texto('.horarios__vazio')).toBe('Nenhum horário livre neste dia.');

      await clicar(botoes('.faixa__dia')[1]);
      pedidoDeHorarios('2026-11-10').flush(null, { status: 500, statusText: 'Server Error' });
      await atualizar();
      expect(texto('.passo__falha p')).toBe('Não foi possível carregar os horários.');

      await clicar(botao('Tentar novamente'));
      pedidoDeHorarios('2026-11-10').flush([horario(10, 9, 0)]);
      await atualizar();
      expect(textos('.horarios__chip')).toEqual(['09:00']);
    });
  });

  describe('confirmação', () => {
    it('escolher o horário mostra De → Para, e nada é gravado antes do modal', async () => {
      await prontoComHorarios();
      expect(tela.querySelector('#titulo-confirmar')).toBeNull();

      await escolherHorario('14:30');

      expect(texto('.troca')).toBe('De seg, 09/11 às 10:00 → Para seg, 09/11 às 14:30');
      await clicar(botao('Confirmar reagendamento'));

      const caixa = modal()!;
      expect(caixa.querySelector('h3')?.textContent?.trim()).toBe('Confirme o reagendamento');
      expect(linhas('.confirmacao__linha', caixa)).toEqual([
        'Paciente Ana Souza',
        'Médico Dra. Helena Martins · Clínica Geral',
        'De seg, 09/11 às 10:00',
        'Para seg, 09/11 às 14:30'
      ]);
    });

    it('o envio só sai pelo modal: confirmar sem o modal aberto não grava', async () => {
      await prontoComHorarios();
      await escolherHorario('14:30');

      (harness.routeDebugElement!.componentInstance as ReagendarComponent).confirmar();
      await atualizar();

      controle.expectNone(`${API}/appointments/50/horario`);
      expect(modal()).toBeNull();
    });

    it('"Voltar e alterar" fecha o modal sem gravar', async () => {
      await prontoComHorarios();
      await escolherHorario('09:00');
      await clicar(botao('Confirmar reagendamento'));

      await clicar(botao('Voltar e alterar', modal()!));

      expect(modal()).toBeNull();
      expect(texto('.troca')).toContain('Para seg, 09/11 às 09:00');
    });

    it('"Reagendar" manda só o início, exatamente como veio da lista, e trava tudo durante o envio', async () => {
      await prontoComHorarios();
      const espera = navegar();
      await escolherHorario('14:30');
      await clicar(botao('Confirmar reagendamento'));

      await clicar(botao('Reagendar', modal()!));
      const pedido = controle.expectOne(`${API}/appointments/50/horario`);

      expect(pedido.request.method).toBe('PATCH');
      expect(pedido.request.body).toStrictEqual({ inicio: instante(9, 14, 30) });
      expect(botao('Reagendando...', modal()!).disabled).toBe(true);
      expect(botao('Voltar e alterar', modal()!).disabled).toBe(true);
      expect(botoes('.horarios__chip').every(chip => chip.disabled)).toBe(true);
      expect(espera).not.toHaveBeenCalled();

      pedido.flush(agendamento({ inicio: instante(9, 14, 30), fim: instante(9, 15, 0), status: 'agendado' }));
      await atualizar();
    });

    it('200 volta à agenda no dia novo, na visão Dia', async () => {
      await prontoComHorarios();
      await clicar(botoes('.faixa__dia')[3]);
      pedidoDeHorarios('2026-11-12').flush([horario(12, 16, 0)]);
      await atualizar();
      const espera = navegar();
      await escolherHorario('16:00');
      await clicar(botao('Confirmar reagendamento'));
      await clicar(botao('Reagendar', modal()!));

      controle.expectOne(`${API}/appointments/50/horario`).flush(agendamento({ inicio: instante(12, 16, 0), fim: instante(12, 16, 30) }));
      await atualizar();

      expect(espera).toHaveBeenCalledWith(['/agenda'], { queryParams: { dia: '2026-11-12', visao: 'dia' } });
    });

    it('409 mostra o motivo, fecha o modal, limpa o horário e recarrega os livres do dia', async () => {
      await prontoComHorarios();
      const espera = navegar();
      await escolherHorario('14:30');
      await clicar(botao('Confirmar reagendamento'));
      await clicar(botao('Reagendar', modal()!));

      controle
        .expectOne(`${API}/appointments/50/horario`)
        .flush({ detail: 'Esse horário acabou de ser ocupado.' }, { status: 409, statusText: 'Conflict' });
      await atualizar();

      expect(texto('.reagendar__aviso')).toBe('Esse horário acabou de ser ocupado.');
      expect(modal()).toBeNull();
      expect(tela.querySelector('#titulo-confirmar')).toBeNull();
      pedidoDeHorarios('2026-11-09').flush([horario(9, 9, 0)]);
      await atualizar();
      expect(textos('.horarios__chip')).toEqual(['09:00']);
      expect(espera).not.toHaveBeenCalled();
    });

    it('409 sem detail usa a mensagem do horário indisponível', async () => {
      await prontoComHorarios();
      await escolherHorario('14:30');
      await clicar(botao('Confirmar reagendamento'));
      await clicar(botao('Reagendar', modal()!));

      controle.expectOne(`${API}/appointments/50/horario`).flush(null, { status: 409, statusText: 'Conflict' });
      await atualizar();

      expect(texto('.reagendar__aviso')).toBe('Esse horário não está mais disponível.');
      pedidoDeHorarios('2026-11-09').flush([]);
    });

    it.each([
      [400, { detail: 'Escolha um horário diferente do atual.' }, 'Escolha um horário diferente do atual.'],
      [404, { detail: 'Agendamento não encontrado' }, 'Agendamento não encontrado'],
      [500, null, 'Não foi possível reagendar. Tente novamente.']
    ])('%s mostra o detail ou a mensagem genérica, mantém o horário e não recarrega', async (status, corpo, mensagem) => {
      await prontoComHorarios();
      await escolherHorario('14:30');
      await clicar(botao('Confirmar reagendamento'));
      await clicar(botao('Reagendar', modal()!));

      controle.expectOne(`${API}/appointments/50/horario`).flush(corpo, { status, statusText: 'Erro' });
      await atualizar();

      expect(texto('.reagendar__aviso')).toBe(mensagem);
      expect(modal()).toBeNull();
      expect(texto('.troca')).toContain('Para seg, 09/11 às 14:30');
      expect(botao('Confirmar reagendamento').disabled).toBe(false);
    });
  });
});
