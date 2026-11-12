import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AgendarComponent } from './agendar.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { MENSAGEM_SEM_PRONTUARIO } from '../../services/me.service';
import { Appointment } from '../../models/appointment.model';
import { UsuarioSessao } from '../../models/auth.model';
import { HorarioLivre, Medico } from '../../models/doctor.model';
import { Papel } from '../../models/enums';
import { Patient } from '../../models/patient.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const AGORA = new Date(2026, 10, 6, 8, 0);

const MEDICOS: Medico[] = [
  { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral' },
  { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia' },
  { id: 5, name: 'Dra. Rita Alves', specialty: 'clinica_geral' }
];

const PACIENTES: Patient[] = [
  { id: 9, name: 'Ana Souza' },
  { id: 11, name: 'Beatriz Lima' },
  { id: 10, name: 'Álvaro Reis' }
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
    medico_especialidade: 'clinica_geral',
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

  async function abrir(role: Papel, patientId: number | null = 9): Promise<void> {
    vi.useFakeTimers({ now: AGORA, toFake: ['Date'] });
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: usuario(role, patientId) }));
    TestBed.configureTestingModule({
      imports: [AgendarComponent],
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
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

  async function carregarComo(role: 'paciente' | 'recepcionista'): Promise<void> {
    await abrir(role);
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    if (role === 'recepcionista') controle.expectOne(`${API}/patients`).flush(PACIENTES);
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
    await clicar(botoes('.chip').find(chip => chip.textContent?.trim() === 'Clínica geral')!);
    await clicar(botoes('.medico')[0]);
    pedidoDeHorarios('2026-11-06').flush(HORARIOS);
    await fixture.whenStable();
    await clicar(botoes('.horarios__chip')[2]);
  }

  it('o paciente escolhe entre as especialidades que têm médico, sem seletor de paciente', async () => {
    await carregarComo('paciente');

    expect(tela.querySelector('h1')?.textContent).toBe('Agendar minha consulta');
    expect(textos('.chip')).toEqual(['Cardiologia', 'Clínica geral']);
    expect(tela.querySelector('.passo__select')).toBeNull();
    expect(tela.querySelector('.medico')).toBeNull();
  });

  it('a especialidade filtra os médicos, e o médico abre o dia de hoje com os horários livres', async () => {
    await carregarComo('paciente');

    await clicar(botoes('.chip')[1]);
    expect(textos('.medico strong')).toEqual(['Dra. Helena Martins', 'Dra. Rita Alves']);
    expect(textos('.medico span')).toEqual(['Clínica geral', 'Clínica geral']);

    await clicar(botoes('.medico')[0]);
    pedidoDeHorarios('2026-11-06').flush(HORARIOS);
    await fixture.whenStable();

    expect(textos('.horarios__chip')).toEqual(['09:00', '09:30', '14:30']);
    expect(tela.querySelector('.passo--resumo')).toBeNull();
  });

  it('o paciente agenda pelo /me com o início como veio, vê a confirmação e o horário some da lista', async () => {
    await carregarComo('paciente');
    await ateOHorario();

    expect(tela.querySelector('.passo--resumo p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('sex, 06/11 às 14:30 com Dra. Helena Martins.');
    await clicar(botoes('.passo--resumo .mv-botao--primario')[0]);
    const pedido = controle.expectOne(`${API}/me/appointments`);
    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toEqual({ medico_id: 3, inicio: HORARIOS[2].inicio });
    pedido.flush(agendado(HORARIOS[2].inicio), { status: 201, statusText: 'Created' });
    await fixture.whenStable();

    pedidoDeHorarios('2026-11-06').flush(HORARIOS.slice(0, 2));
    await fixture.whenStable();
    expect(tela.querySelector('.agendar__sucesso p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Agendado: sex, 06/11 às 14:30 com Dra. Helena Martins.');
    expect(tela.querySelector('.agendar__sucesso a')?.getAttribute('href')).toBe('/agenda?dia=2026-11-06');
    expect(textos('.horarios__chip')).toEqual(['09:00', '09:30']);
    expect(tela.querySelector('.passo--resumo')).toBeNull();
  });

  it('quem perde a corrida pelo horário vê o motivo e a lista recarrega sozinha', async () => {
    await carregarComo('paciente');
    await ateOHorario();

    await clicar(botoes('.passo--resumo .mv-botao--primario')[0]);
    controle
      .expectOne(`${API}/me/appointments`)
      .flush({ detail: 'Esse horário acabou de ser ocupado.' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(tela.querySelector('.agendar__aviso')?.textContent?.trim()).toBe('Esse horário acabou de ser ocupado.');
    expect(tela.querySelector('.passo--resumo')).toBeNull();
    pedidoDeHorarios('2026-11-06').flush(HORARIOS.slice(0, 2));
    await fixture.whenStable();
    expect(textos('.horarios__chip')).toEqual(['09:00', '09:30']);
  });

  it('a recepcionista escolhe o paciente e agenda pelo /appointments com o id dele', async () => {
    await carregarComo('recepcionista');

    expect(tela.querySelector('h1')?.textContent).toBe('Agendar consulta');
    const seletor = tela.querySelector<HTMLSelectElement>('.passo__select')!;
    expect(Array.from(seletor.options).map(opcao => opcao.textContent?.trim())).toEqual(['Escolha o paciente', 'Álvaro Reis', 'Ana Souza', 'Beatriz Lima']);

    await ateOHorario();
    expect(tela.querySelector('.passo__pendente')?.textContent).toBe('Escolha o paciente para confirmar.');
    expect(botoes('.passo--resumo .mv-botao--primario')[0].disabled).toBe(true);

    seletor.value = '9';
    seletor.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(tela.querySelector('.passo--resumo p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('sex, 06/11 às 14:30 com Dra. Helena Martins para Ana Souza.');

    await clicar(botoes('.passo--resumo .mv-botao--primario')[0]);
    const pedido = controle.expectOne(`${API}/appointments`);
    expect(pedido.request.body).toEqual({ medico_id: 3, paciente_id: 9, inicio: HORARIOS[2].inicio });
    pedido.flush(agendado(HORARIOS[2].inicio, { origem: 'recepcao' }), { status: 201, statusText: 'Created' });
    await fixture.whenStable();
    pedidoDeHorarios('2026-11-06').flush([]);
    await fixture.whenStable();

    expect(tela.querySelector('.agendar__sucesso p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Agendado: sex, 06/11 às 14:30 com Dra. Helena Martins para Ana Souza.'
    );
    expect(tela.querySelector('.horarios__vazio')?.textContent).toBe('Nenhum horário livre neste dia.');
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
    expect(tela.querySelector('.passo__semana span')?.textContent).toBe('seg, 09/11 a dom, 15/11');

    await clicar(botoes('.faixa__dia')[2]);
    pedidoDeHorarios('2026-11-11').flush([]);
    await fixture.whenStable();
    expect(textos('.passo h2')).toContain('Horário · qua, 11/11');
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

    await clicar(botoes('.passo--resumo .mv-botao--primario')[0]);
    controle.expectOne(`${API}/me/appointments`).flush({ detail: 'Sem ficha' }, { status: 403, statusText: 'Forbidden' });
    await fixture.whenStable();

    expect(tela.querySelector('.agendar__estado')?.textContent?.trim()).toBe(MENSAGEM_SEM_PRONTUARIO);
    expect(tela.querySelector('.passo')).toBeNull();
  });

  it('se os médicos não carregam, mostra o erro com Tentar novamente', async () => {
    await abrir('paciente');
    controle.expectOne(`${API}/doctors`).flush({ detail: 'Erro' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();

    expect(tela.querySelector('.agendar__estado p')?.textContent).toBe('Não foi possível carregar os médicos.');
    await clicar(tela.querySelector<HTMLButtonElement>('.agendar__estado button')!);
    controle.expectOne(`${API}/doctors`).flush(MEDICOS);
    await fixture.whenStable();
    expect(textos('.chip')).toEqual(['Cardiologia', 'Clínica geral']);
  });
});
