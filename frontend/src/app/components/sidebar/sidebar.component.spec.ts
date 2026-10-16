import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { SidebarComponent } from './sidebar.component';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { UsuarioSessao } from '../../models/auth.model';
import { Papel } from '../../models/enums';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

@Component({ template: '' })
class TelaVazia {}

function usuario(role: Papel, name: string): UsuarioSessao {
  return {
    id: 7,
    name,
    email: `${role}@medvoice.local`,
    role,
    specialty: role === 'medico' ? 'clinica_geral' : null,
    patient_id: null
  };
}

describe('SidebarComponent', () => {
  let fixture: ComponentFixture<SidebarComponent>;
  let auth: AuthService;
  let controle: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SidebarComponent],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: TelaVazia }])
      ]
    });
    auth = TestBed.inject(AuthService);
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(SidebarComponent);
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  async function entrar(role: Papel, name: string): Promise<void> {
    auth.login(`${role}@medvoice.local`, crypto.randomUUID()).subscribe();
    controle.expectOne(`${API}/auth/login`).flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario: usuario(role, name) });
    await fixture.whenStable();
  }

  function elementos(seletor: string): HTMLElement[] {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(seletor));
  }

  function textos(seletor: string): string[] {
    return elementos(seletor).map(elemento => elemento.textContent?.trim() ?? '');
  }

  function texto(seletor: string): string {
    return textos(seletor)[0] ?? '';
  }

  function botaoSair(): HTMLButtonElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.sidebar__logout')!;
  }

  it.each([
    ['medico', ['Agenda', 'Pacientes', 'Buscar laudos']],
    ['recepcionista', ['Agenda geral', 'Pacientes', 'Novo paciente']],
    ['paciente', ['Início', 'Meus agendamentos', 'Meus dados']]
  ] as const)('o perfil %s vê o próprio menu', async (role, esperado) => {
    await entrar(role, 'Conta de teste');

    expect(textos('.sidebar__nav .sidebar__label')).toEqual(esperado);
  });

  it('troca o menu, o nome e o papel quando a sessão troca, sem recarregar', async () => {
    await entrar('medico', 'Dra. Helena Martins');

    expect(textos('.sidebar__nav .sidebar__label')).toEqual(['Agenda', 'Pacientes', 'Buscar laudos']);
    expect(texto('.sidebar__user-name')).toBe('Dra. Helena Martins');
    expect(texto('.sidebar__user-role')).toBe('Médico(a)');

    auth.limparSessao();
    await entrar('recepcionista', 'Carla Souza');

    expect(textos('.sidebar__nav .sidebar__label')).toEqual(['Agenda geral', 'Pacientes', 'Novo paciente']);
    expect(texto('.sidebar__user-name')).toBe('Carla Souza');
    expect(texto('.sidebar__user-role')).toBe('Recepcionista');
  });

  it('tela que ainda não existe aparece desabilitada, com "em breve" e sem link', async () => {
    await entrar('medico', 'Dra. Helena Martins');
    const [agenda, pacientes, buscar] = elementos('.sidebar__nav .sidebar__item');

    for (const item of [agenda, buscar]) {
      expect(item.tagName).toBe('SPAN');
      expect(item.getAttribute('aria-disabled')).toBe('true');
      expect(item.hasAttribute('href')).toBe(false);
      expect(item.textContent).toContain('em breve');
    }
    expect(pacientes.getAttribute('href')).toBe('/patients');
  });

  it('o logo leva à tela inicial do perfil', async () => {
    await entrar('paciente', 'Conta de teste');

    expect(elementos('.sidebar__brand')[0].getAttribute('href')).toBe('/portal');
  });

  it('o paciente tem Início e Meus dados no portal; agendamentos seguem em breve', async () => {
    await entrar('paciente', 'Conta de teste');
    const [inicio, agendamentos, dados] = elementos('.sidebar__nav .sidebar__item');

    expect(inicio.getAttribute('href')).toBe('/portal');
    expect(dados.getAttribute('href')).toBe('/portal#meus-dados');
    expect(agendamentos.tagName).toBe('SPAN');
    expect(agendamentos.textContent).toContain('em breve');
  });

  it.each([
    ['recepcionista', '/patients/new', ['Novo paciente']],
    ['recepcionista', '/patients/edit/5', ['Pacientes']],
    ['recepcionista', '/patients?busca=ana', ['Pacientes']],
    ['medico', '/patients/3/consultations/new', ['Pacientes']],
    ['medico', '/sem-acesso', []],
    ['paciente', '/portal', ['Início']],
    ['paciente', '/portal#meus-dados', ['Meus dados']]
  ] as const)('perfil %s em %s acende só %j', async (role, url, esperado) => {
    await entrar(role, 'Conta de teste');

    await router.navigateByUrl(url);
    await fixture.whenStable();

    expect(textos('.sidebar__nav .is-active .sidebar__label')).toEqual(esperado);
  });

  it.each([
    ['204', (pedido: TestRequest) => pedido.flush(null, { status: 204, statusText: 'No Content' })],
    ['401', (pedido: TestRequest) => pedido.flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' })],
    ['sem conexão', (pedido: TestRequest) => pedido.error(new ProgressEvent('error'))]
  ])('Sair com resposta %s limpa a sessão e leva a /login, sem returnUrl', async (_caso, responder) => {
    await entrar('medico', 'Dra. Helena Martins');
    await router.navigateByUrl('/patients/3');

    botaoSair().click();
    const pedido = controle.expectOne(`${API}/auth/logout`);
    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.headers.get('Authorization')).toMatch(/^Bearer /);
    responder(pedido);
    await fixture.whenStable();

    expect(auth.logado()).toBe(false);
    expect(sessionStorage.getItem('medvoice-sessao')).toBeNull();
    expect(router.url).toBe('/login');
  });

  it('dois cliques seguidos em Sair mandam um pedido só', async () => {
    await entrar('medico', 'Dra. Helena Martins');

    botaoSair().click();
    botaoSair().click();

    controle.expectOne(`${API}/auth/logout`).flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
  });

  describe('recolher', () => {
    const CHAVE = 'medvoice-sidebar-collapsed';

    function telaDe(estreita: boolean): void {
      vi.stubGlobal('matchMedia', (consulta: string) => ({ matches: estreita && consulta.includes('max-width'), media: consulta }));
    }

    function criar(): ComponentFixture<SidebarComponent> {
      const nova = TestBed.createComponent(SidebarComponent);
      nova.detectChanges();
      return nova;
    }

    function recolhida(alvo: ComponentFixture<SidebarComponent>): boolean {
      return (alvo.nativeElement as HTMLElement).classList.contains('is-collapsed');
    }

    afterEach(() => vi.unstubAllGlobals());

    it('no computador começa aberta, e recolher vira a preferência guardada', () => {
      telaDe(false);
      const sidebar = criar();
      expect(recolhida(sidebar)).toBe(false);

      (sidebar.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.sidebar__toggle')?.click();
      sidebar.detectChanges();

      expect(recolhida(sidebar)).toBe(true);
      expect(localStorage.getItem(CHAVE)).toBe('1');
      expect(recolhida(criar())).toBe(true);
    });

    it('no celular começa recolhida mesmo com a preferência de aberta, e abrir ali não muda a preferência', () => {
      localStorage.setItem(CHAVE, '0');
      telaDe(true);
      const sidebar = criar();
      expect(recolhida(sidebar)).toBe(true);

      (sidebar.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.sidebar__toggle')?.click();
      sidebar.detectChanges();

      expect(recolhida(sidebar)).toBe(false);
      expect(localStorage.getItem(CHAVE)).toBe('0');
    });
  });
});
