import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, Routes, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideEnvironmentNgxMask } from 'ngx-mask';
import { PrimeiroAcessoComponent } from './primeiro-acesso.component';
import { Andamento } from './andamento';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { AuthService } from '../../services/auth.service';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const ANDAMENTO_KEY = 'medvoice-onboarding';

@Component({ template: 'Portal do paciente' })
class PortalFalsoComponent {}

@Component({ template: 'Tela de login' })
class LoginFalsoComponent {}

const ROTAS: Routes = [
  { path: 'acesso/:token', component: PrimeiroAcessoComponent },
  { path: 'acesso', component: PrimeiroAcessoComponent },
  { path: 'portal', component: PortalFalsoComponent },
  { path: 'login', component: LoginFalsoComponent }
];

const PACIENTE: UsuarioSessao = {
  id: 12,
  name: 'Maria Conceição',
  email: 'maria@medvoice.local',
  role: 'paciente',
  specialty: null,
  patient_id: 5
};

interface Aberta {
  harness: RouterTestingHarness;
  controle: HttpTestingController;
  router: Router;
}

async function abrir(url: string): Promise<Aberta> {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(ROTAS),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      provideEnvironmentNgxMask()
    ]
  });
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  harness.detectChanges();
  return { harness, controle: TestBed.inject(HttpTestingController), router: TestBed.inject(Router) };
}

function tela(harness: RouterTestingHarness): string {
  harness.detectChanges();
  return harness.routeNativeElement?.textContent ?? '';
}

function componente(harness: RouterTestingHarness): PrimeiroAcessoComponent {
  return harness.routeDebugElement?.componentInstance as PrimeiroAcessoComponent;
}

function clicar(harness: RouterTestingHarness, seletor: string): void {
  harness.detectChanges();
  (harness.routeNativeElement?.querySelector(seletor) as HTMLElement).click();
}

function espiarComSucesso(controle: HttpTestingController, token: string): void {
  controle.expectOne(`${API}/auth/primeiro-acesso/${token}`).flush({
    nome: 'Maria Conceição',
    email_mascarado: 'm***@medvoice.local',
    expira_em: '2026-10-18T12:00:00Z'
  });
}

function guardarAndamento(passo: Andamento['passo']): string {
  const access_token = crypto.randomUUID();
  const andamento: Andamento = { access_token, nome: 'Maria Conceição', email_mascarado: 'm***@medvoice.local', passo };
  sessionStorage.setItem(ANDAMENTO_KEY, JSON.stringify(andamento));
  return access_token;
}

function andamentoGuardado(): Andamento | null {
  const guardado = sessionStorage.getItem(ANDAMENTO_KEY);
  return guardado ? (JSON.parse(guardado) as Andamento) : null;
}

describe('PrimeiroAcessoComponent', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    sessionStorage.clear();
  });

  it('abrir e dar F5 nas boas-vindas só espia o link, sem trocá-lo', async () => {
    const token = crypto.randomUUID();
    for (let carga = 0; carga < 2; carga++) {
      if (carga > 0) TestBed.resetTestingModule();
      const { harness, controle } = await abrir(`/acesso/${token}`);

      expect(tela(harness)).toContain('Conferindo o seu link');
      espiarComSucesso(controle, token);

      const conteudo = tela(harness);
      expect(conteudo).toContain('Olá, Maria Conceição');
      expect(conteudo).toContain('m***@medvoice.local');
      controle.expectNone(`${API}/auth/patient-access`);
    }
  });

  it('link usado mostra "Link inválido ou expirado" com o login e a orientação de pedir outro', async () => {
    const token = crypto.randomUUID();
    const { harness, controle } = await abrir(`/acesso/${token}`);

    controle.expectOne(`${API}/auth/primeiro-acesso/${token}`).flush({ detail: 'Link inválido ou expirado' }, { status: 401, statusText: 'Unauthorized' });

    const conteudo = tela(harness);
    expect(conteudo).toContain('Link inválido ou expirado');
    expect(conteudo).toContain('peça um novo link à recepção');
    expect(harness.routeNativeElement?.querySelector('a.btn-primary')?.getAttribute('href')).toBe('/login');
  });

  it('sem conexão mostra "Tentar novamente", que espia o link de novo', async () => {
    const token = crypto.randomUUID();
    const { harness, controle } = await abrir(`/acesso/${token}`);

    controle.expectOne(`${API}/auth/primeiro-acesso/${token}`).error(new ProgressEvent('error'));
    expect(tela(harness)).toContain('Não foi possível conectar');

    clicar(harness, 'button.btn-primary');
    espiarComSucesso(controle, token);

    expect(tela(harness)).toContain('Olá, Maria Conceição');
  });

  it('sem token na barra e sem andamento guardado mostra o link inválido', async () => {
    const { harness } = await abrir('/acesso');

    expect(tela(harness)).toContain('Link inválido ou expirado');
  });

  it('Começar troca o link, guarda o andamento e tira o token da barra', async () => {
    const token = crypto.randomUUID();
    const tokenDeOnboarding = crypto.randomUUID();
    const { harness, controle, router } = await abrir(`/acesso/${token}`);
    espiarComSucesso(controle, token);

    clicar(harness, 'button.btn-primary');
    const troca = controle.expectOne(`${API}/auth/patient-access`);
    expect(troca.request.body).toEqual({ token });
    troca.flush({ access_token: tokenDeOnboarding, token_type: 'bearer' });
    await harness.fixture.whenStable();

    expect(router.url).toBe('/acesso');
    expect(andamentoGuardado()).toEqual({ access_token: tokenDeOnboarding, nome: 'Maria Conceição', email_mascarado: 'm***@medvoice.local', passo: 'cadastro' });
    expect(tela(harness)).toContain('Seus dados');
  });

  it('link gasto entre a abertura e o clique em Começar mostra o link inválido', async () => {
    const token = crypto.randomUUID();
    const { harness, controle } = await abrir(`/acesso/${token}`);
    espiarComSucesso(controle, token);

    clicar(harness, 'button.btn-primary');
    controle.expectOne(`${API}/auth/patient-access`).flush({ detail: 'Link inválido ou expirado' }, { status: 401, statusText: 'Unauthorized' });

    expect(tela(harness)).toContain('Link inválido ou expirado');
    expect(andamentoGuardado()).toBeNull();
  });

  it.each([
    ['cadastro', 'Seus dados'],
    ['senha', 'Crie a sua senha']
  ] as const)('F5 no passo %s retoma pelo andamento, sem nenhum pedido', async (passo, titulo) => {
    guardarAndamento(passo);
    const { harness } = await abrir('/acesso');

    expect(tela(harness)).toContain(titulo);
  });

  it('Continuar manda só os campos preenchidos com o token de onboarding e vai para a senha', async () => {
    const tokenDeOnboarding = guardarAndamento('cadastro');
    const { harness, controle } = await abrir('/acesso');
    componente(harness).cadastroForm.patchValue({ age: 34, phone: '19999990000', observations: '   ' });

    clicar(harness, 'button[type=submit]');
    const pedido = controle.expectOne(`${API}/auth/completar-cadastro`);
    expect(pedido.request.method).toBe('PUT');
    expect(pedido.request.body).toEqual({ age: 34, phone: '19999990000' });
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${tokenDeOnboarding}`);
    pedido.flush(null);

    expect(tela(harness)).toContain('Crie a sua senha');
    expect(andamentoGuardado()?.passo).toBe('senha');
  });

  it('Seus dados segue a régua do servidor: idade inteira e observações até 1000 caracteres, sem pedido fora dela', async () => {
    guardarAndamento('cadastro');
    const { harness, controle } = await abrir('/acesso');
    const form = componente(harness).cadastroForm;

    form.patchValue({ age: 34.5, observations: 'x'.repeat(1001) });
    clicar(harness, 'button[type=submit]');

    controle.expectNone(`${API}/auth/completar-cadastro`);
    expect(tela(harness)).toContain('use um número inteiro de 0 a 150');
    expect(tela(harness)).toContain('Use no máximo 1000 caracteres');
    expect(harness.routeNativeElement?.querySelector('#acesso-observacoes')?.getAttribute('maxlength')).toBe('1000');

    form.patchValue({ age: 34, observations: 'x'.repeat(1000) });
    expect(form.valid).toBe(true);
  });

  it('tempo do onboarding esgotado mostra o aviso, apaga o andamento e não vai ao login', async () => {
    guardarAndamento('cadastro');
    const { harness, controle, router } = await abrir('/acesso');

    clicar(harness, 'button[type=submit]');
    controle.expectOne(`${API}/auth/completar-cadastro`).flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' });
    await harness.fixture.whenStable();

    expect(tela(harness)).toContain('O tempo para concluir acabou');
    expect(andamentoGuardado()).toBeNull();
    expect(router.url).toBe('/acesso');
  });

  it('a senha exige 8 caracteres, cabe em 72 bytes e a confirmação igual', async () => {
    guardarAndamento('senha');
    const { harness } = await abrir('/acesso');
    const form = componente(harness).senhaForm;
    const base = crypto.randomUUID().replace(/-/g, '');

    form.setValue({ senha: base.slice(0, 7), confirmacao: base.slice(0, 7) });
    expect(form.controls.senha.hasError('minlength')).toBe(true);

    const acentuada = 'é'.repeat(21) + base;
    form.setValue({ senha: acentuada, confirmacao: acentuada });
    expect(acentuada.length).toBeLessThan(72);
    expect(form.controls.senha.hasError('bytes')).toBe(true);

    form.setValue({ senha: base, confirmacao: `${base}x` });
    expect(form.controls.senha.valid).toBe(true);
    expect(form.hasError('senhasDiferentes')).toBe(true);

    form.setValue({ senha: base, confirmacao: base });
    expect(form.valid).toBe(true);
  });

  it('Criar senha abre a sessão plena, apaga o andamento e oferece agendar a primeira consulta', async () => {
    const tokenDeOnboarding = guardarAndamento('senha');
    const novaSenha = crypto.randomUUID();
    const tokenDaSessao = crypto.randomUUID();
    const { harness, controle, router } = await abrir('/acesso');
    componente(harness).senhaForm.setValue({ senha: novaSenha, confirmacao: novaSenha });

    clicar(harness, 'button[type=submit]');
    const pedido = controle.expectOne(`${API}/auth/definir-senha`);
    expect(pedido.request.body).toEqual({ nova_senha: novaSenha });
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${tokenDeOnboarding}`);
    pedido.flush({ access_token: tokenDaSessao, token_type: 'bearer', usuario: PACIENTE });
    await harness.fixture.whenStable();

    const auth = TestBed.inject(AuthService);
    const tela = harness.routeNativeElement as HTMLElement;
    expect(router.url).toBe('/acesso');
    expect(auth.token()).toBe(tokenDaSessao);
    expect(auth.papel()).toBe('paciente');
    expect(andamentoGuardado()).toBeNull();
    expect(Array.from(tela.querySelectorAll('.acesso-passos li')).map(item => item.textContent?.trim())).toEqual([
      'Boas-vindas',
      'Seus dados',
      'Sua senha',
      'Sua consulta'
    ]);
    expect(tela.querySelector('.acesso-passos .atual')?.textContent?.trim()).toBe('Sua consulta');
    expect(tela.querySelector('h1')?.textContent).toBe('Sua conta está pronta');
    expect(tela.querySelector('.acesso-acoes .btn-primary')?.getAttribute('href')).toBe('/agendar');
    expect(tela.querySelector('.acesso-acoes .btn-secundario')?.getAttribute('href')).toBe('/portal');
  });

  it('Agora não leva ao portal sem passar pelo login', async () => {
    const tokenDeOnboarding = guardarAndamento('senha');
    const novaSenha = crypto.randomUUID();
    const tokenDaSessao = crypto.randomUUID();
    const { harness, controle, router } = await abrir('/acesso');
    componente(harness).senhaForm.setValue({ senha: novaSenha, confirmacao: novaSenha });

    clicar(harness, 'button[type=submit]');
    const pedido = controle.expectOne(`${API}/auth/definir-senha`);
    expect(pedido.request.body).toEqual({ nova_senha: novaSenha });
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${tokenDeOnboarding}`);
    pedido.flush({ access_token: tokenDaSessao, token_type: 'bearer', usuario: PACIENTE });
    await harness.fixture.whenStable();

    clicar(harness, '.acesso-acoes .btn-secundario');
    await harness.fixture.whenStable();

    expect(router.url).toBe('/portal');
    expect(TestBed.inject(AuthService).token()).toBe(tokenDaSessao);
  });
});
