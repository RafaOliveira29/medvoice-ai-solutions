import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { Observable } from 'rxjs';
import { ConsultationService } from './consultation.service';
import { AuthService } from './auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { UsuarioSessao } from '../models/auth.model';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

const USUARIO: UsuarioSessao = {
  id: 1,
  name: 'Helena Martins',
  email: 'medica@medvoice.local',
  role: 'medico',
  specialty: 'clinica_geral',
  patient_id: null
};

describe('ConsultationService com o interceptor de sessão', () => {
  let service: ConsultationService;
  let controle: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: USUARIO }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(ConsultationService);
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function responder401(chamada: Observable<unknown>, url: string): void {
    chamada.subscribe({ error: () => {} });
    controle.expectOne(url).flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' });
  }

  it('401 ao criar a consulta da gravação limpa a sessão sem navegar', () => {
    responder401(service.createConsultation({ paciente_id: 3 }), `${API}/consultations/`);

    expect(TestBed.inject(AuthService).logado()).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('401 no upload do áudio limpa a sessão sem navegar', () => {
    responder401(service.uploadConsultationAudio(42, new Blob(['audio'])), `${API}/consultations/42/audio`);

    expect(TestBed.inject(AuthService).logado()).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('401 ao salvar o laudo limpa a sessão sem navegar', () => {
    responder401(service.updateConsultation(42, { laudo: '### Conduta\nRepouso' }), `${API}/consultations/42`);

    expect(TestBed.inject(AuthService).logado()).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('401 ao consultar o andamento continua levando a /login', () => {
    responder401(service.getConsultation(42), `${API}/consultations/42`);

    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { returnUrl: '/' } });
  });
});
