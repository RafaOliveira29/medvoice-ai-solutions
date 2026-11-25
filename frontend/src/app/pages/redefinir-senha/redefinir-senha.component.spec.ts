import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { RedefinirSenhaComponent } from './redefinir-senha.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

describe('RedefinirSenhaComponent', () => {
  let harness: RouterTestingHarness;
  let controle: HttpTestingController;
  let token: string;
  let senha: string;

  beforeEach(async () => {
    token = `${crypto.randomUUID()}/x`;
    senha = `S${crypto.randomUUID().slice(0, 12)}`;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'redefinir-senha/:token', component: RedefinirSenhaComponent },
          { path: 'login', children: [] }
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/redefinir-senha/${encodeURIComponent(token)}`);
  });

  afterEach(() => {
    controle.verify();
    vi.restoreAllMocks();
  });

  function tela(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  async function digitar(id: string, valor: string): Promise<void> {
    const campo = tela().querySelector<HTMLInputElement>(`#${id}`)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    campo.dispatchEvent(new Event('blur'));
    await harness.fixture.whenStable();
  }

  async function preencher(nova: string, confirmacao = nova): Promise<void> {
    await digitar('redefinir-senha', nova);
    await digitar('redefinir-confirmacao', confirmacao);
  }

  async function enviar(): Promise<void> {
    tela().querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await harness.fixture.whenStable();
  }

  function pedido(): TestRequest {
    return controle.expectOne(req => req.method === 'POST' && req.url.startsWith(`${API}/auth/redefinir-senha/`));
  }

  it('abre o formulário de nova senha, sem mostrar o token', () => {
    expect(tela().querySelector('h1')?.textContent).toBe('Crie a sua senha');
    expect(tela().querySelector('#redefinir-senha')?.getAttribute('type')).toBe('password');
    expect(tela().querySelector('#redefinir-senha')?.getAttribute('autocomplete')).toBe('new-password');
    expect(tela().textContent).not.toContain(token);
    expect(document.title).not.toContain(token);
  });

  it('vazio não envia e pede a senha', async () => {
    await enviar();

    controle.expectNone(req => req.url.includes('/auth/redefinir-senha/'));
    expect(tela().querySelector('#redefinir-senha-dica')?.textContent).toContain('Informe a nova senha');
  });

  it('com menos de 8 caracteres não envia', async () => {
    await preencher('Abc1234');
    await enviar();

    controle.expectNone(req => req.url.includes('/auth/redefinir-senha/'));
    expect(tela().querySelector('#redefinir-senha-dica')?.classList).toContain('redefinir__erro-campo');
  });

  it('acima de 72 bytes UTF-8 não envia, mesmo com menos de 72 caracteres', async () => {
    await preencher('á'.repeat(37));
    await enviar();

    controle.expectNone(req => req.url.includes('/auth/redefinir-senha/'));
    expect(tela().querySelector('#redefinir-senha-dica')?.textContent).toContain('no máximo 72 bytes');
  });

  it('confirmação diferente não envia', async () => {
    await preencher(senha, `${senha}x`);
    await enviar();

    controle.expectNone(req => req.url.includes('/auth/redefinir-senha/'));
    expect(tela().querySelector('#redefinir-confirmacao-erro')?.textContent).toBe('As senhas não conferem.');
  });

  it('72 bytes exatos passam, e o pedido leva o token codificado na URL, a senha no corpo e nenhum Bearer', async () => {
    const limite = 'á'.repeat(36);
    await preencher(limite);
    await enviar();
    const req = pedido();

    expect(req.request.url).toBe(`${API}/auth/redefinir-senha/${encodeURIComponent(token)}`);
    expect(req.request.body).toEqual({ nova_senha: limite });
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('204: "Senha definida, entre pelo login", sem campo de senha na tela e com o formulário limpo', async () => {
    await preencher(senha);
    await enviar();
    pedido().flush(null, { status: 204, statusText: 'No Content' });
    await harness.fixture.whenStable();

    expect(tela().querySelector('h1')?.textContent).toBe('Senha definida, entre pelo login.');
    expect(tela().querySelector('a.mv-botao')?.getAttribute('href')).toBe('/login');
    expect(tela().querySelector('input[type="password"]')).toBeNull();
    const componente = harness.routeDebugElement!.componentInstance as RedefinirSenhaComponent;
    expect(componente.form.getRawValue()).toEqual({ senha: '', confirmacao: '' });
    expect(JSON.stringify([componente.estado(), componente.enviando(), componente.erro()])).not.toContain(senha);
  });

  it('401: "Link inválido ou expirado.", fica na tela (sem ir ao login) e não mostra nem registra o token', async () => {
    const espioes = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'log')];
    await preencher(senha);
    await enviar();
    pedido().flush({ detail: 'Link inválido ou expirado.' }, { status: 401, statusText: 'Unauthorized' });
    await harness.fixture.whenStable();

    expect(tela().querySelector('h1')?.textContent).toBe('Link inválido ou expirado.');
    expect(TestBed.inject(Router).url).toBe(`/redefinir-senha/${encodeURIComponent(token)}`);
    expect(TestBed.inject(Router).url).not.toContain('/login');
    expect(tela().textContent).not.toContain(token);
    expect(tela().querySelector('input[type="password"]')).toBeNull();
    for (const espiao of espioes) expect(JSON.stringify(espiao.mock.calls)).not.toContain(token);
  });

  it('422 mostra a regra da senha e deixa tentar de novo', async () => {
    await preencher(senha);
    await enviar();
    pedido().flush({ detail: [{ loc: ['body', 'nova_senha'], msg: 'x', type: 'x' }] }, { status: 422, statusText: 'Unprocessable' });
    await harness.fixture.whenStable();

    expect(tela().querySelector('[role="alert"]')?.textContent).toBe('A senha não foi aceita: ela precisa ter de 8 a 72 bytes.');
    expect(tela().querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
    expect(tela().textContent).not.toContain(token);
  });

  it('sem conexão mostra a mensagem de rede', async () => {
    await preencher(senha);
    await enviar();
    pedido().error(new ProgressEvent('error'), { status: 0 });
    await harness.fixture.whenStable();

    expect(tela().querySelector('[role="alert"]')?.textContent).toContain('Não foi possível conectar ao servidor');
  });
});
