import { TestBed } from '@angular/core/testing';
import { HttpParams, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';
import { UsuarioSessao } from '../models/auth.model';
import { REDIRECIONAR_EM_401 } from '../interceptors/contexto-http';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;
const STORAGE_KEY = 'medvoice-sessao';

const USUARIO: UsuarioSessao = {
  id: 7,
  name: 'José Conceição',
  email: 'medica@medvoice.local',
  role: 'medico',
  specialty: 'clinica_geral',
  patient_id: null
};

function configurar(): { auth: AuthService; controle: HttpTestingController } {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting()]
  });
  return { auth: TestBed.inject(AuthService), controle: TestBed.inject(HttpTestingController) };
}

describe('AuthService', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    sessionStorage.clear();
  });

  it('hidrata a sessão do sessionStorage de forma síncrona, sem esperar HTTP', () => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: crypto.randomUUID(), usuario: USUARIO }));

    const { auth } = configurar();

    expect(auth.logado()).toBe(true);
    expect(auth.usuario()).toEqual(USUARIO);
    expect(auth.papel()).toBe('medico');
  });

  it('começa deslogado quando não há sessão guardada', () => {
    const { auth } = configurar();

    expect(auth.logado()).toBe(false);
    expect(auth.usuario()).toBeNull();
    expect(auth.papel()).toBeNull();
    expect(auth.token()).toBeNull();
  });

  it.each([
    ['JSON quebrado', '{quebrado'],
    ['papel desconhecido', JSON.stringify({ access_token: 'x', usuario: { ...USUARIO, role: 'admin' } })],
    ['sem token', JSON.stringify({ usuario: USUARIO })]
  ])('descarta sessão guardada inválida (%s)', (_caso, guardada) => {
    sessionStorage.setItem(STORAGE_KEY, guardada);

    const { auth } = configurar();

    expect(auth.logado()).toBe(false);
  });

  it('login envia form-urlencoded e guarda token e usuário', () => {
    const { auth, controle } = configurar();
    const senha = crypto.randomUUID();
    const token = crypto.randomUUID();
    let recebido: UsuarioSessao | undefined;

    auth.login('medica@medvoice.local', senha).subscribe(usuario => (recebido = usuario));
    const pedido = controle.expectOne(`${API}/auth/login`);
    const corpo = pedido.request.body as HttpParams;

    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
    expect(corpo.get('username')).toBe('medica@medvoice.local');
    expect(corpo.get('password')).toBe(senha);

    pedido.flush({ access_token: token, token_type: 'bearer', usuario: USUARIO });

    expect(recebido).toEqual(USUARIO);
    expect(auth.token()).toBe(token);
    expect(auth.logado()).toBe(true);
  });

  it('iniciarSessao guarda a resposta no formato do login e sobrevive ao F5', () => {
    const token = crypto.randomUUID();
    const { auth } = configurar();

    auth.iniciarSessao({ access_token: token, token_type: 'bearer', usuario: { ...USUARIO, role: 'paciente', patient_id: 3 } });

    expect(auth.token()).toBe(token);
    expect(auth.papel()).toBe('paciente');
    TestBed.resetTestingModule();
    const recarregado = configurar().auth;
    expect(recarregado.token()).toBe(token);
    expect(recarregado.rotaInicial()).toBe('/portal');
  });

  it('a sessão do administrador sobrevive ao F5 e abre no painel', () => {
    const token = crypto.randomUUID();
    const { auth } = configurar();

    auth.iniciarSessao({ access_token: token, token_type: 'bearer', usuario: { ...USUARIO, role: 'administrador', specialty: null } });
    TestBed.resetTestingModule();
    const recarregado = configurar().auth;

    expect(recarregado.logado()).toBe(true);
    expect(recarregado.papel()).toBe('administrador');
    expect(recarregado.rotaInicial()).toBe('/admin');
  });

  it('preserva o nome com acento depois do F5, sem decodificar o JWT', () => {
    const decodificar = vi.spyOn(window, 'atob');
    const { auth, controle } = configurar();
    auth.login('medica@medvoice.local', crypto.randomUUID()).subscribe();
    controle.expectOne(`${API}/auth/login`).flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario: USUARIO });

    TestBed.resetTestingModule();
    const recarregado = configurar().auth;

    expect(recarregado.usuario()?.name).toBe('José Conceição');
    expect(decodificar).not.toHaveBeenCalled();
  });

  it('trocarSenha manda a senha atual e a nova e guarda o token novo como a sessão', () => {
    const tokenAntigo = crypto.randomUUID();
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: tokenAntigo, usuario: USUARIO }));
    const { auth, controle } = configurar();
    const senhaAtual = crypto.randomUUID();
    const novaSenha = crypto.randomUUID();
    const tokenNovo = crypto.randomUUID();
    let concluiu = false;

    auth.trocarSenha(senhaAtual, novaSenha).subscribe(() => (concluiu = true));
    const pedido = controle.expectOne(`${API}/auth/senha`);
    const corpo = pedido.request.body as Record<string, unknown>;
    const corpoCerto = corpo['senha_atual'] === senhaAtual && corpo['nova_senha'] === novaSenha && Object.keys(corpo).length === 2;
    expect(pedido.request.method).toBe('POST');
    expect(corpoCerto).toBe(true);
    pedido.flush({ access_token: tokenNovo, token_type: 'bearer', usuario: USUARIO });

    const guardada = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as { access_token?: string };
    const tokenGuardadoEhONovo = auth.token() === tokenNovo && guardada.access_token === tokenNovo;
    expect(concluiu).toBe(true);
    expect(tokenGuardadoEhONovo).toBe(true);
    expect(auth.usuario()).toEqual(USUARIO);
  });

  it('trocarSenha com erro não mexe na sessão', () => {
    const tokenAntigo = crypto.randomUUID();
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: tokenAntigo, usuario: USUARIO }));
    const { auth, controle } = configurar();
    let falhou = false;

    auth.trocarSenha(crypto.randomUUID(), crypto.randomUUID()).subscribe({ error: () => (falhou = true) });
    controle.expectOne(`${API}/auth/senha`).flush({ detail: 'A senha atual não confere.' }, { status: 409, statusText: 'Conflict' });

    const tokenMantido = auth.token() === tokenAntigo;
    expect(falhou).toBe(true);
    expect(tokenMantido).toBe(true);
  });

  it('revalidar sem sessão guardada não chama o /auth/me', () => {
    const { auth, controle } = configurar();

    auth.revalidar();

    controle.expectNone(`${API}/auth/me`);
  });

  it('revalidar atualiza o usuário pelo /auth/me e mantém o token', () => {
    const token = crypto.randomUUID();
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: token, usuario: USUARIO }));
    const { auth, controle } = configurar();

    auth.revalidar();
    controle.expectOne(`${API}/auth/me`).flush({ ...USUARIO, name: 'José Conceição Filho' });

    expect(auth.usuario()?.name).toBe('José Conceição Filho');
    expect(auth.token()).toBe(token);
    expect(sessionStorage.getItem(STORAGE_KEY)).toContain('José Conceição Filho');
  });

  it.each([
    ['medico', '/agenda'],
    ['recepcionista', '/agenda'],
    ['paciente', '/portal'],
    ['administrador', '/admin']
  ] as const)('rotaInicial do %s é %s', (role, destino) => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: crypto.randomUUID(), usuario: { ...USUARIO, role } }));
    const { auth } = configurar();

    expect(auth.rotaInicial()).toBe(destino);
  });

  it('rotaInicial sem sessão é /login', () => {
    const { auth } = configurar();

    expect(auth.rotaInicial()).toBe('/login');
  });

  it('limparSessao apaga o signal e o sessionStorage', () => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: crypto.randomUUID(), usuario: USUARIO }));
    const { auth } = configurar();

    auth.limparSessao();

    expect(auth.logado()).toBe(false);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it.each([
    ['204', (pedido: TestRequest) => pedido.flush(null, { status: 204, statusText: 'No Content' })],
    ['401', (pedido: TestRequest) => pedido.flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' })],
    ['sem conexão', (pedido: TestRequest) => pedido.error(new ProgressEvent('error'))]
  ])('logout limpa a sessão depois da resposta do servidor, mesmo com %s', (_caso, responder) => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: crypto.randomUUID(), usuario: USUARIO }));
    const { auth, controle } = configurar();
    let terminou = false;

    auth.logout().subscribe({ complete: () => (terminou = true) });
    const pedido = controle.expectOne(`${API}/auth/logout`);

    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.context.get(REDIRECIONAR_EM_401)).toBe(false);
    expect(auth.logado()).toBe(true);

    responder(pedido);

    expect(auth.logado()).toBe(false);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(terminou).toBe(true);
  });

  it('logout desiste do servidor travado depois de 5 s e limpa a sessão', () => {
    vi.useFakeTimers();
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: crypto.randomUUID(), usuario: USUARIO }));
      const { auth, controle } = configurar();
      let terminou = false;

      auth.logout().subscribe({ complete: () => (terminou = true) });
      const pedido = controle.expectOne(`${API}/auth/logout`);

      vi.advanceTimersByTime(4999);
      expect(auth.logado()).toBe(true);
      expect(terminou).toBe(false);

      vi.advanceTimersByTime(1);
      expect(auth.logado()).toBe(false);
      expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(terminou).toBe(true);
      expect(pedido.cancelled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
