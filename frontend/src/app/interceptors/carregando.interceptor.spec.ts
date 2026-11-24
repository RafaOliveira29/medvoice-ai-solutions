import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { carregandoInterceptor } from './carregando.interceptor';
import { authInterceptor } from './auth.interceptor';
import { emSegundoPlano } from './contexto-http';
import { CarregandoService } from '../services/carregando.service';
import { ConsultationService } from '../services/consultation.service';
import { AuthService } from '../services/auth.service';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

describe('carregandoInterceptor', () => {
  let http: HttpClient;
  let controle: HttpTestingController;
  let carregando: CarregandoService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([carregandoInterceptor, authInterceptor])), provideHttpClientTesting()]
    });
    http = TestBed.inject(HttpClient);
    controle = TestBed.inject(HttpTestingController);
    carregando = TestBed.inject(CarregandoService);
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  it('acende durante a requisição e apaga quando ela responde', () => {
    http.get(`${API}/patients`).subscribe();
    expect(carregando.ativo()).toBe(true);

    controle.expectOne(`${API}/patients`).flush([]);
    expect(carregando.ativo()).toBe(false);
  });

  it('apaga também no erro', () => {
    http.put(`${API}/patients/1`, {}).subscribe({ error: () => undefined });
    expect(carregando.ativo()).toBe(true);

    controle.expectOne(`${API}/patients/1`).flush({ detail: 'erro' }, { status: 500, statusText: 'Server Error' });
    expect(carregando.ativo()).toBe(false);
  });

  it('apaga quando a requisição é cancelada antes de responder', () => {
    const inscricao = http.get(`${API}/patients`).subscribe();
    const pedido = controle.expectOne(`${API}/patients`);
    expect(carregando.ativo()).toBe(true);

    inscricao.unsubscribe();

    expect(pedido.cancelled).toBe(true);
    expect(carregando.ativo()).toBe(false);
  });

  it('com duas requisições, só apaga quando a última termina', () => {
    http.get(`${API}/patients`).subscribe();
    http.get(`${API}/doctors`).subscribe();

    controle.expectOne(`${API}/patients`).flush([]);
    expect(carregando.ativo()).toBe(true);

    controle.expectOne(`${API}/doctors`).flush([]);
    expect(carregando.ativo()).toBe(false);
  });

  it('o login, que é uma ação da pessoa, acende a barra', () => {
    TestBed.inject(AuthService).login('recepcao@medvoice.local', crypto.randomUUID()).subscribe({ error: () => undefined });
    const pedido = controle.expectOne(`${API}/auth/login`);

    expect(carregando.ativo()).toBe(true);
    pedido.flush({ detail: 'E-mail ou senha inválidos.' }, { status: 401, statusText: 'Unauthorized' });
    expect(carregando.ativo()).toBe(false);
  });

  it('requisição de fundo (emSegundoPlano) não acende a barra', () => {
    http.get(`${API}/consultations/9`, { context: emSegundoPlano() }).subscribe();

    expect(carregando.ativo()).toBe(false);
    controle.expectOne(`${API}/consultations/9`).flush({});
    expect(carregando.ativo()).toBe(false);
  });

  it('o acompanhamento do processamento corre em segundo plano; abrir a consulta acende', () => {
    const consultas = TestBed.inject(ConsultationService);

    consultas.acompanharProcessamento(9).subscribe();
    expect(carregando.ativo()).toBe(false);
    controle.expectOne(`${API}/consultations/9`).flush({});

    consultas.getConsultation(9).subscribe();
    expect(carregando.ativo()).toBe(true);
    controle.expectOne(`${API}/consultations/9`).flush({});
    expect(carregando.ativo()).toBe(false);
  });
});
