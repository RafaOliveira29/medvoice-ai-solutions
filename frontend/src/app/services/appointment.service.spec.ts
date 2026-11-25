import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AppointmentService } from './appointment.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { Appointment } from '../models/appointment.model';
import { UsuarioSessao } from '../models/auth.model';
import { Papel } from '../models/enums';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

const AGENDAMENTO: Appointment = {
  id: 12,
  inicio: '2026-11-06T17:30:00Z',
  fim: '2026-11-06T18:00:00Z',
  status: 'agendado',
  origem: 'paciente',
  medico_id: 3,
  medico_nome: 'Dra. Helena Martins',
  medico_especialidade: 'clinica_geral', medico_especialidade_nome: 'Clínica Geral',
  paciente_id: 9,
  paciente_nome: 'Ana Souza',
  consultation_id: null
};

function usuario(role: Papel): UsuarioSessao {
  return {
    id: 7,
    name: 'Conta de teste',
    email: `${role}@medvoice.local`,
    role,
    specialty: role === 'medico' ? 'clinica_geral' : null,
    patient_id: role === 'paciente' ? 9 : null
  };
}

describe('AppointmentService', () => {
  let controle: HttpTestingController;
  let token: string;

  function servicoDo(role: Papel): AppointmentService {
    token = crypto.randomUUID();
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: token, usuario: usuario(role) }));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    return TestBed.inject(AppointmentService);
  }

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  it('a equipe lê a semana em /appointments com o intervalo e sem medico_id quando não escolhe médico', () => {
    let recebidos: Appointment[] | undefined;

    servicoDo('medico').listar({ tipo: 'periodo', inicio: '2026-11-02', fim: '2026-11-08' }).subscribe(lista => (recebidos = lista));
    const pedido = controle.expectOne(req => req.url === `${API}/appointments`);
    pedido.flush([AGENDAMENTO]);

    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.params.get('data_inicio')).toBe('2026-11-02');
    expect(pedido.request.params.get('data_fim')).toBe('2026-11-08');
    expect(pedido.request.params.has('medico_id')).toBe(false);
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(recebidos).toEqual([AGENDAMENTO]);
  });

  it('a recepção filtra por médico com medico_id', () => {
    servicoDo('recepcionista').listar({ tipo: 'periodo', inicio: '2026-11-02', fim: '2026-11-08', medicoId: 3 }).subscribe();
    const pedido = controle.expectOne(req => req.url === `${API}/appointments`);
    pedido.flush([]);

    expect(pedido.request.params.get('medico_id')).toBe('3');
  });

  it('o paciente lê a própria agenda em /me/appointments, sem id de paciente', () => {
    servicoDo('paciente').listar({ tipo: 'periodo', inicio: '2026-11-02', fim: '2026-11-08' }).subscribe();
    const pedido = controle.expectOne(req => req.url === `${API}/me/appointments`);
    pedido.flush([]);

    expect(pedido.request.params.get('data_inicio')).toBe('2026-11-02');
    expect(pedido.request.params.has('paciente_id')).toBe(false);
  });

  it('a situação vai como status, repetido quando há mais de uma', () => {
    servicoDo('medico').listar({ tipo: 'periodo', inicio: '2026-11-02', fim: '2026-11-08', situacoes: ['faltou', 'cancelado'] }).subscribe();
    const pedido = controle.expectOne(req => req.url === `${API}/appointments`);
    pedido.flush([]);

    expect(pedido.request.params.getAll('status')).toEqual(['faltou', 'cancelado']);
    expect(pedido.request.params.get('data_inicio')).toBe('2026-11-02');
  });

  it('com paciente, vai o paciente_id com limit 50 e offset, sem período', () => {
    servicoDo('recepcionista').listar({ tipo: 'paciente', pacienteId: 9, offset: 50, medicoId: 4, situacoes: ['realizado'] }).subscribe();
    const pedido = controle.expectOne(req => req.url === `${API}/appointments`);
    pedido.flush([]);

    expect(pedido.request.params.get('paciente_id')).toBe('9');
    expect(pedido.request.params.get('limit')).toBe('50');
    expect(pedido.request.params.get('offset')).toBe('50');
    expect(pedido.request.params.get('medico_id')).toBe('4');
    expect(pedido.request.params.getAll('status')).toEqual(['realizado']);
    expect(pedido.request.params.has('data_inicio')).toBe(false);
    expect(pedido.request.params.has('data_fim')).toBe(false);
  });

  it('o paciente logado nunca manda paciente_id nem medico_id, nem se quem chama pedir; a situação vai', () => {
    servicoDo('paciente').listar({ tipo: 'paciente', pacienteId: 12, offset: 0, medicoId: 3, situacoes: ['cancelado'] }).subscribe();
    const pedido = controle.expectOne(req => req.url === `${API}/me/appointments`);
    pedido.flush([]);

    expect(pedido.request.params.keys()).toEqual(['status']);
    expect(pedido.request.params.get('status')).toBe('cancelado');
  });

  it('a recepção muda o status com PATCH em /appointments/{id}/status e recebe o agendamento atualizado', () => {
    let recebido: Appointment | undefined;

    servicoDo('recepcionista').mudarStatus(12, 'confirmado').subscribe(agendamento => (recebido = agendamento));
    const pedido = controle.expectOne(`${API}/appointments/12/status`);
    pedido.flush({ ...AGENDAMENTO, status: 'confirmado' });

    expect(pedido.request.method).toBe('PATCH');
    expect(pedido.request.body).toEqual({ status: 'confirmado' });
    expect(recebido?.status).toBe('confirmado');
  });

  it('o paciente agenda pelo /me/appointments só com o médico e o início, que vai intacto', () => {
    const inicio = '2026-11-06T17:30:00+00:00';
    let recebido: Appointment | undefined;

    servicoDo('paciente').agendar(3, inicio).subscribe(agendamento => (recebido = agendamento));
    const pedido = controle.expectOne(`${API}/me/appointments`);
    pedido.flush(AGENDAMENTO, { status: 201, statusText: 'Created' });

    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toEqual({ medico_id: 3, inicio });
    expect(recebido).toEqual(AGENDAMENTO);
  });

  it('a recepção agenda pelo /appointments informando o paciente', () => {
    servicoDo('recepcionista').agendar(3, '2026-11-06T17:30:00+00:00', 9).subscribe();
    const pedido = controle.expectOne(`${API}/appointments`);
    pedido.flush({ ...AGENDAMENTO, origem: 'recepcao' }, { status: 201, statusText: 'Created' });

    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toEqual({ medico_id: 3, paciente_id: 9, inicio: '2026-11-06T17:30:00+00:00' });
  });

  it('o paciente cancela pelo /me/appointments/{id}/status', () => {
    servicoDo('paciente').mudarStatus(12, 'cancelado').subscribe();
    const pedido = controle.expectOne(`${API}/me/appointments/12/status`);
    pedido.flush({ ...AGENDAMENTO, status: 'cancelado' });

    expect(pedido.request.method).toBe('PATCH');
    expect(pedido.request.body).toEqual({ status: 'cancelado' });
  });

  it('a recepção lê um agendamento por id em /appointments/{id}', () => {
    let recebido: Appointment | undefined;

    servicoDo('recepcionista').buscar(12).subscribe(agendamento => (recebido = agendamento));
    const pedido = controle.expectOne(`${API}/appointments/12`);
    pedido.flush(AGENDAMENTO);

    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(recebido).toEqual(AGENDAMENTO);
  });

  it('a recepção reagenda em /appointments/{id}/horario com o corpo só com o início, intacto', () => {
    const inicio = '2026-11-09T13:30:00-03:00';
    let recebido: Appointment | undefined;

    servicoDo('recepcionista').reagendar(12, inicio).subscribe(agendamento => (recebido = agendamento));
    const pedido = controle.expectOne(`${API}/appointments/12/horario`);
    pedido.flush({ ...AGENDAMENTO, inicio: '2026-11-09T16:30:00Z' });

    expect(pedido.request.method).toBe('PATCH');
    expect(pedido.request.body).toStrictEqual({ inicio });
    expect(Object.keys(pedido.request.body as object)).toEqual(['inicio']);
    expect(recebido?.inicio).toBe('2026-11-09T16:30:00Z');
  });

  it.each(['medico', 'recepcionista'] as const)('%s lê o resumo do paciente em /appointments/resumo só com o paciente_id', papel => {
    const resumo = { agendado: 2, confirmado: 1, realizado: 7, faltou: 3, cancelado: 0 };
    let recebido: unknown;

    servicoDo(papel).resumo(9).subscribe(r => (recebido = r));
    const pedido = controle.expectOne(req => req.url === `${API}/appointments/resumo`);
    pedido.flush(resumo);

    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.params.keys()).toEqual(['paciente_id']);
    expect(pedido.request.params.get('paciente_id')).toBe('9');
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(recebido).toEqual(resumo);
  });
});
