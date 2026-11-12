import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpContext, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { authInterceptor } from './auth.interceptor';
import { REDIRECIONAR_EM_401, comTokenDeOnboarding } from './contexto-http';
import { AuthService } from '../services/auth.service';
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

describe('authInterceptor', () => {
  let token: string;
  let http: HttpClient;
  let controle: HttpTestingController;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    token = crypto.randomUUID();
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: token, usuario: USUARIO }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    http = TestBed.inject(HttpClient);
    controle = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function falhar(url: string, status: number, metodo = 'GET', context?: HttpContext): HttpErrorResponse[] {
    const erros: HttpErrorResponse[] = [];
    http.request(metodo, url, { body: {}, context }).subscribe({ error: (erro: HttpErrorResponse) => erros.push(erro) });
    controle.expectOne(url).flush({ detail: 'erro' }, { status, statusText: 'erro' });
    return erros;
  }

  it('anexa o Bearer nas rotas protegidas', () => {
    http.get(`${API}/patients`).subscribe();
    const pedido = controle.expectOne(`${API}/patients`);
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    pedido.flush([]);
  });

  it('anexa o Bearer no GET /auth/me, que não é rota pública', () => {
    http.get(`${API}/auth/me`).subscribe();
    const pedido = controle.expectOne(`${API}/auth/me`);
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    pedido.flush(USUARIO);
  });

  it.each([
    ['POST', '/auth/login'],
    ['POST', '/auth/patient-access'],
    ['GET', `/auth/primeiro-acesso/${crypto.randomUUID()}`],
    ['POST', `/auth/redefinir-senha/${crypto.randomUUID()}`]
  ])('não anexa o Bearer na rota pública %s %s', (metodo, caminho) => {
    http.request(metodo, `${API}${caminho}`, { body: {} }).subscribe();
    const pedido = controle.expectOne(`${API}${caminho}`);
    expect(pedido.request.headers.has('Authorization')).toBe(false);
    pedido.flush({});
  });

  it('o prefixo público vale só para o método declarado', () => {
    const url = `${API}/auth/primeiro-acesso/${crypto.randomUUID()}`;
    http.post(url, {}).subscribe();
    const pedido = controle.expectOne(url);
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    pedido.flush({});
  });

  it('401 da redefinição de senha (link vencido) não mexe na sessão nem navega para o login', () => {
    const erros = falhar(`${API}/auth/redefinir-senha/${crypto.randomUUID()}`, 401, 'POST');

    expect(erros[0].status).toBe(401);
    expect(auth.token()).toBe(token);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('com o token de onboarding no contexto, anexa esse Bearer no lugar do da sessão', () => {
    const tokenDeOnboarding = crypto.randomUUID();
    http.put(`${API}/auth/completar-cadastro`, {}, { context: comTokenDeOnboarding(tokenDeOnboarding) }).subscribe();
    const pedido = controle.expectOne(`${API}/auth/completar-cadastro`);
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${tokenDeOnboarding}`);
    pedido.flush(null);
  });

  it('401 com o token de onboarding não mexe na sessão nem navega', () => {
    const erros = falhar(`${API}/auth/definir-senha`, 401, 'POST', comTokenDeOnboarding(crypto.randomUUID()));

    expect(auth.logado()).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(erros[0].status).toBe(401);
  });

  it('não envia o token para outra origem', () => {
    http.get('https://exemplo.com/recurso').subscribe();
    const pedido = controle.expectOne('https://exemplo.com/recurso');
    expect(pedido.request.headers.has('Authorization')).toBe(false);
    pedido.flush({});
  });

  it('401 numa rota protegida limpa a sessão e navega para /login com returnUrl', () => {
    const erros = falhar(`${API}/patients`, 401);

    expect(auth.logado()).toBe(false);
    expect(sessionStorage.getItem('medvoice-sessao')).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { returnUrl: '/' } });
    expect(erros[0].status).toBe(401);
  });

  it.each([
    ['POST', '/auth/login'],
    ['POST', '/auth/patient-access'],
    ['GET', `/auth/primeiro-acesso/${crypto.randomUUID()}`]
  ])('401 da rota pública %s %s não navega e não mexe na sessão', (metodo, caminho) => {
    const erros = falhar(`${API}${caminho}`, 401, metodo);

    expect(auth.logado()).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(erros[0].status).toBe(401);
  });

  it('401 com REDIRECIONAR_EM_401 desligado limpa a sessão sem navegar', () => {
    const contexto = new HttpContext().set(REDIRECIONAR_EM_401, false);
    const erros = falhar(`${API}/consultations/`, 401, 'POST', contexto);

    expect(auth.logado()).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(erros[0].status).toBe(401);
  });

  it.each([403, 409, 500])('status %i volta ao componente sem deslogar nem navegar', (status) => {
    const erros = falhar(`${API}/patients`, status);

    expect(auth.logado()).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(erros[0].status).toBe(status);
  });

  it('status 0 (servidor fora do ar) não desloga nem navega', () => {
    const erros: HttpErrorResponse[] = [];
    http.get(`${API}/patients`).subscribe({ error: (erro: HttpErrorResponse) => erros.push(erro) });
    controle.expectOne(`${API}/patients`).error(new ProgressEvent('error'));

    expect(auth.logado()).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(erros[0].status).toBe(0);
  });
});
