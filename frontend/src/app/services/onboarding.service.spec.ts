import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { Observable } from 'rxjs';
import { OnboardingService } from './onboarding.service';
import { AuthService } from './auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { UsuarioSessao } from '../models/auth.model';
import { CadastroDoPaciente, OnboardingResponse, PrimeiroAcesso } from '../models/onboarding.model';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

const PACIENTE: UsuarioSessao = {
  id: 12,
  name: 'Maria Conceição',
  email: 'maria@medvoice.local',
  role: 'paciente',
  specialty: null,
  patient_id: 5
};

describe('OnboardingService com o interceptor de sessão', () => {
  let service: OnboardingService;
  let controle: HttpTestingController;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(OnboardingService);
    controle = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  it('espiar faz o GET do link sem Bearer e devolve nome, e-mail mascarado e expiração', () => {
    const token = crypto.randomUUID();
    const resposta: PrimeiroAcesso = { nome: 'Maria Conceição', email_mascarado: 'm***@medvoice.local', expira_em: '2026-10-18T12:00:00Z' };
    let recebido: PrimeiroAcesso | undefined;

    service.espiar(token).subscribe(dados => (recebido = dados));
    const pedido = controle.expectOne(`${API}/auth/primeiro-acesso/${token}`);
    pedido.flush(resposta);

    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.headers.has('Authorization')).toBe(false);
    expect(recebido).toEqual(resposta);
  });

  it('iniciar troca o token do link pelo de onboarding num POST sem Bearer', () => {
    const token = crypto.randomUUID();
    const resposta: OnboardingResponse = { access_token: crypto.randomUUID(), token_type: 'bearer' };
    let recebido: OnboardingResponse | undefined;

    service.iniciar(token).subscribe(dados => (recebido = dados));
    const pedido = controle.expectOne(`${API}/auth/patient-access`);
    pedido.flush(resposta);

    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toEqual({ token });
    expect(pedido.request.headers.has('Authorization')).toBe(false);
    expect(recebido).toEqual(resposta);
    expect(auth.logado()).toBe(false);
  });

  it('completarCadastro envia os campos com os nomes do paciente e o Bearer de onboarding', () => {
    const tokenDeOnboarding = crypto.randomUUID();
    const cadastro: CadastroDoPaciente = { age: 34, gender: 'Feminino', phone: '(19) 99999-0000', observations: 'Alergia a dipirona' };
    let terminou = false;

    service.completarCadastro(tokenDeOnboarding, cadastro).subscribe({ complete: () => (terminou = true) });
    const pedido = controle.expectOne(`${API}/auth/completar-cadastro`);
    pedido.flush(null);

    expect(pedido.request.method).toBe('PUT');
    expect(pedido.request.body).toEqual(cadastro);
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${tokenDeOnboarding}`);
    expect(terminou).toBe(true);
  });

  it('definirSenha envia nova_senha com o Bearer de onboarding e inicia a sessão plena', () => {
    const tokenDeOnboarding = crypto.randomUUID();
    const novaSenha = crypto.randomUUID();
    const tokenDaSessao = crypto.randomUUID();
    let recebido: UsuarioSessao | undefined;

    service.definirSenha(tokenDeOnboarding, novaSenha).subscribe(usuario => (recebido = usuario));
    const pedido = controle.expectOne(`${API}/auth/definir-senha`);

    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toEqual({ nova_senha: novaSenha });
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${tokenDeOnboarding}`);
    expect(auth.logado()).toBe(false);

    pedido.flush({ access_token: tokenDaSessao, token_type: 'bearer', usuario: PACIENTE });

    expect(recebido).toEqual(PACIENTE);
    expect(auth.token()).toBe(tokenDaSessao);
    expect(auth.rotaInicial()).toBe('/portal');
    expect(sessionStorage.getItem('medvoice-sessao')).toContain(tokenDaSessao);
  });

  it.each<[string, (s: OnboardingService) => Observable<unknown>]>([
    ['espiar', s => s.espiar(crypto.randomUUID())],
    ['iniciar', s => s.iniciar(crypto.randomUUID())],
    ['completarCadastro', s => s.completarCadastro(crypto.randomUUID(), {})],
    ['definirSenha', s => s.definirSenha(crypto.randomUUID(), crypto.randomUUID())]
  ])('401 em %s volta para a tela sem navegar e sem sessão', (_caso, chamar) => {
    const erros: HttpErrorResponse[] = [];

    chamar(service).subscribe({ error: (erro: HttpErrorResponse) => erros.push(erro) });
    controle.expectOne(() => true).flush({ detail: 'Link inválido ou expirado' }, { status: 401, statusText: 'Unauthorized' });

    expect(erros[0].status).toBe(401);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(auth.logado()).toBe(false);
  });
});
