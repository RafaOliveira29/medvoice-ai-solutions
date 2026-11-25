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
    ['medico', ['Agenda', 'Pacientes', 'Buscar laudos e exames', 'Meu perfil']],
    ['recepcionista', ['Agenda geral', 'Pacientes', 'Novo paciente', 'Meu perfil']],
    ['paciente', ['Início', 'Meus agendamentos', 'Meus exames', 'Meus dados']]
  ] as const)('o perfil %s vê o próprio menu', async (role, esperado) => {
    await entrar(role, 'Conta de teste');

    expect(textos('.sidebar__nav .sidebar__label')).toEqual(esperado);
  });

  it('troca o menu, o nome e o papel quando a sessão troca, sem recarregar', async () => {
    await entrar('medico', 'Dra. Helena Martins');

    expect(textos('.sidebar__nav .sidebar__label')).toEqual(['Agenda', 'Pacientes', 'Buscar laudos e exames', 'Meu perfil']);
    expect(texto('.sidebar__user-name')).toBe('Dra. Helena Martins');
    expect(texto('.sidebar__user-role')).toBe('Médico(a)');

    auth.limparSessao();
    await entrar('recepcionista', 'Carla Souza');

    expect(textos('.sidebar__nav .sidebar__label')).toEqual(['Agenda geral', 'Pacientes', 'Novo paciente', 'Meu perfil']);
    expect(texto('.sidebar__user-name')).toBe('Carla Souza');
    expect(texto('.sidebar__user-role')).toBe('Recepcionista');
  });

  it('todo item do médico é um link, e "Buscar laudos e exames" abre a busca', async () => {
    await entrar('medico', 'Dra. Helena Martins');
    const [agenda, pacientes, buscar] = elementos('.sidebar__nav .sidebar__item');

    expect(buscar.tagName).toBe('A');
    expect(buscar.getAttribute('href')).toBe('/buscar-laudos');
    expect(buscar.textContent).not.toContain('em breve');
    expect(agenda.getAttribute('href')).toBe('/agenda');
    expect(pacientes.getAttribute('href')).toBe('/patients');
  });

  it.each(['recepcionista', 'paciente'] as const)('%s não tem o item de buscar laudos', async (papel) => {
    await entrar(papel, 'Conta de teste');

    expect(textos('.sidebar__nav .sidebar__label')).not.toContain('Buscar laudos e exames');
    expect(elementos('.sidebar__nav a[href="/buscar-laudos"]')).toEqual([]);
  });

  it.each(['medico', 'recepcionista'] as const)('%s chega ao Meu perfil pelo último item do menu', async (papel) => {
    await entrar(papel, 'Conta de teste');
    const itens = elementos('.sidebar__nav .sidebar__item');

    expect(itens[itens.length - 1].getAttribute('href')).toBe('/perfil');
  });

  it.each(['paciente', 'administrador'] as const)('%s não tem o item Meu perfil', async (papel) => {
    await entrar(papel, 'Conta de teste');

    expect(textos('.sidebar__nav .sidebar__label')).not.toContain('Meu perfil');
    expect(elementos('.sidebar__nav a[href="/perfil"]')).toEqual([]);
  });

  it('o logo leva à tela inicial do perfil', async () => {
    await entrar('paciente', 'Conta de teste');

    expect(elementos('.sidebar__brand')[0].getAttribute('href')).toBe('/portal');
  });

  it('o paciente tem Início, Meus exames e Meus dados em telas próprias do portal, e Meus agendamentos na agenda', async () => {
    await entrar('paciente', 'Conta de teste');
    const [inicio, agendamentos, exames, dados] = elementos('.sidebar__nav .sidebar__item');

    expect(inicio.getAttribute('href')).toBe('/portal');
    expect(exames.getAttribute('href')).toBe('/portal/exames');
    expect(dados.getAttribute('href')).toBe('/portal/meus-dados');
    expect(agendamentos.getAttribute('href')).toBe('/agenda');
  });

  it('o administrador tem menu próprio, com Painel, Usuários, Especialidades e Pacientes, sem nenhuma entrada clínica', async () => {
    await entrar('administrador', 'Ana Gestora');
    const itens = elementos('.sidebar__nav .sidebar__item');

    expect(itens.map(item => item.getAttribute('href'))).toEqual(['/admin', '/admin/usuarios', '/admin/especialidades', '/patients']);
    expect(itens.map(item => item.textContent?.trim())).toEqual(['Painel', 'Usuários', 'Especialidades', 'Pacientes']);
    expect(fixture.nativeElement.textContent).toContain('Administrador(a)');
  });

  it('a recepcionista chega à agenda geral pelo menu', async () => {
    await entrar('recepcionista', 'Carla Souza');

    expect(elementos('.sidebar__nav .sidebar__item')[0].getAttribute('href')).toBe('/agenda');
    expect(elementos('.sidebar__brand')[0].getAttribute('href')).toBe('/agenda');
  });

  it.each([
    ['recepcionista', '/patients/new', ['Novo paciente']],
    ['recepcionista', '/patients/edit/5', ['Pacientes']],
    ['recepcionista', '/patients?busca=ana', ['Pacientes']],
    ['medico', '/patients/3/consultations/new', ['Pacientes']],
    ['medico', '/sem-acesso', []],
    ['medico', '/agenda', ['Agenda']],
    ['medico', '/buscar-laudos', ['Buscar laudos e exames']],
    ['medico', '/perfil', ['Meu perfil']],
    ['recepcionista', '/perfil', ['Meu perfil']],
    ['paciente', '/agenda', ['Meus agendamentos']],
    ['paciente', '/portal', ['Início']],
    ['paciente', '/portal/meus-dados', ['Meus dados']],
    ['administrador', '/admin', ['Painel']],
    ['administrador', '/admin/usuarios?role=medico', ['Usuários']],
    ['administrador', '/admin/especialidades', ['Especialidades']],
    ['administrador', '/patients/edit/5', ['Pacientes']]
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

  it('durante a saída o botão diz "Saindo..." e fica desabilitado', async () => {
    await entrar('medico', 'Dra. Helena Martins');
    expect(botaoSair().textContent?.trim()).toBe('Sair');

    botaoSair().click();
    fixture.detectChanges();

    expect(botaoSair().disabled).toBe(true);
    expect(botaoSair().textContent?.trim()).toBe('Saindo...');
    expect(botaoSair().getAttribute('aria-label')).toBe('Saindo...');
    controle.expectOne(`${API}/auth/logout`).flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
  });

  describe('recolher', () => {
    const CHAVE = 'medvoice-sidebar-collapsed';

    type Ouvinte = (evento: MediaQueryListEvent) => void;
    let ouvintes: Ouvinte[] = [];

    function telaDe(estreita: boolean): (agoraEstreita: boolean) => void {
      ouvintes = [];
      vi.stubGlobal('matchMedia', (consulta: string) => ({
        matches: estreita && consulta.includes('max-width'),
        media: consulta,
        addEventListener: (_tipo: 'change', ouvinte: Ouvinte) => ouvintes.push(ouvinte),
        removeEventListener: (_tipo: 'change', ouvinte: Ouvinte) => (ouvintes = ouvintes.filter(atual => atual !== ouvinte))
      }));
      return agoraEstreita => ouvintes.forEach(ouvinte => ouvinte({ matches: agoraEstreita } as MediaQueryListEvent));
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

    it('na gaveta do celular o menu vem inteiro mesmo com a preferência de recolhido, sem mudar a preferência', () => {
      localStorage.setItem(CHAVE, '1');
      telaDe(true);
      const sidebar = criar();

      expect(recolhida(sidebar)).toBe(false);
      expect((sidebar.nativeElement as HTMLElement).querySelector('.sidebar__brand')).toBeTruthy();
      expect(localStorage.getItem(CHAVE)).toBe('1');
    });

    it('girar a tela troca entre gaveta e menu recolhido sem recriar o componente', () => {
      localStorage.setItem(CHAVE, '1');
      const mudarLargura = telaDe(false);
      const sidebar = criar();
      expect(recolhida(sidebar)).toBe(true);

      mudarLargura(true);
      sidebar.detectChanges();
      expect(recolhida(sidebar)).toBe(false);

      mudarLargura(false);
      sidebar.detectChanges();
      expect(recolhida(sidebar)).toBe(true);
    });

    it('para de ouvir a largura da tela quando o componente é destruído', () => {
      telaDe(false);
      const sidebar = criar();
      expect(ouvintes).toHaveLength(1);

      sidebar.destroy();

      expect(ouvintes).toHaveLength(0);
    });
  });

  it('avisa o shell quando um item ou o logo é escolhido, mesmo o da página atual', async () => {
    await entrar('medico', 'Dra. Helena Martins');
    await router.navigateByUrl('/patients');
    let avisos = 0;
    fixture.componentInstance.itemEscolhido.subscribe(() => avisos++);

    elementos('.sidebar__nav a.sidebar__item')[0].click();
    elementos('.sidebar__brand')[0].click();

    expect(avisos).toBe(2);
  });

  it('aberta pelo shell, ganha a classe que mostra a gaveta', () => {
    expect((fixture.nativeElement as HTMLElement).classList.contains('is-open')).toBe(false);

    fixture.componentRef.setInput('aberta', true);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).classList.contains('is-open')).toBe(true);
  });
});
