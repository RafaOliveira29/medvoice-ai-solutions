import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideEnvironmentNgxMask } from 'ngx-mask';
import { routes } from './app.routes';
import { UsuarioSessao } from './models/auth.model';
import { Papel } from './models/enums';

interface Chegada {
  url: string;
  tela: string;
  harness: RouterTestingHarness;
}

const PERMITIDAS_AO_ADMINISTRADOR = new Set([
  '/admin',
  '/admin/usuarios',
  '/admin/usuarios/novo',
  '/admin/usuarios/5/editar',
  '/admin/usuarios/5/horarios',
  '/admin/especialidades',
  '/patients',
  '/patients/new',
  '/patients/edit/5',
  '/sem-acesso'
]);

const CAMINHOS_DAS_ROTAS = routes
  .map(rota => rota.path)
  .filter((caminho): caminho is string => caminho !== undefined && caminho !== '**')
  .map(caminho => `/${caminho.replace(/:[^/]+/g, '5')}`);

const ROTAS_CLINICAS = [
  '/agenda',
  '/agenda/5/reagendar',
  '/agendar',
  '/buscar-laudos',
  '/patients/5/consultations/new',
  '/patients/5/consultations/record',
  '/patients/5/consultations/import',
  '/patients/5/consultations/9/process',
  '/patients/5/consultations/9/report',
  '/patients/5/prescriptions/new',
  '/patients/5/prescriptions/3/edit',
  '/patients/5/exam-requests/4/edit',
  '/portal',
  '/portal/exames',
  '/portal/meus-dados'
];

async function navegar(url: string, role: Papel | null): Promise<Chegada> {
  if (role !== null) {
    const usuario: UsuarioSessao = { id: 1, name: 'Teste', email: 'teste@medvoice.local', role, specialty: null, patient_id: null };
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario }));
  }
  TestBed.configureTestingModule({
    providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting(), provideEnvironmentNgxMask()]
  });
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  return {
    url: TestBed.inject(Router).url,
    tela: harness.routeNativeElement?.textContent ?? '',
    harness
  };
}

describe('rotas por papel', () => {
  afterEach(() => sessionStorage.clear());

  describe('casos de borda', () => {
    it('/ sem sessão leva a /login', async () => {
      expect((await navegar('/', null)).url).toBe('/login');
    });

    it('/login com sessão leva à rota inicial do papel', async () => {
      expect((await navegar('/login', 'medico')).url).toBe('/agenda');
    });

    it('/login sem sessão mostra a tela de entrada', async () => {
      const chegada = await navegar('/login', null);

      expect(chegada.url).toBe('/login');
      expect(chegada.harness.routeNativeElement?.querySelector('app-login-form')).toBeTruthy();
    });

    it('/acesso/:token sem sessão abre o primeiro acesso, carregado sob demanda', async () => {
      const token = crypto.randomUUID();
      const chegada = await navegar(`/acesso/${token}`, null);

      expect(chegada.url).toBe(`/acesso/${token}`);
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-primeiro-acesso');
    });

    it('/redefinir-senha/:token sem sessão abre a redefinição, carregada sob demanda', async () => {
      const token = crypto.randomUUID();
      const chegada = await navegar(`/redefinir-senha/${token}`, null);

      expect(chegada.url).toBe(`/redefinir-senha/${token}`);
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-redefinir-senha');
    });

    it.each([
      ['administrador', '/admin'],
      ['medico', '/agenda'],
      ['paciente', '/portal']
    ] as const)('/redefinir-senha/:token com sessão de %s leva a %s, sem trocar a sessão', async (role, destino) => {
      expect((await navegar(`/redefinir-senha/${crypto.randomUUID()}`, role)).url).toBe(destino);
    });

    it('/acesso/:token com uma sessão aberta na aba leva à tela inicial dela, sem trocá-la pela do paciente', async () => {
      expect((await navegar(`/acesso/${crypto.randomUUID()}`, 'recepcionista')).url).toBe('/agenda');
    });

    it('/patients sem sessão leva a /login com returnUrl', async () => {
      expect((await navegar('/patients', null)).url).toBe('/login?returnUrl=%2Fpatients');
    });

    it('/portal como paciente mostra o portal, carregado sob demanda', async () => {
      const chegada = await navegar('/portal', 'paciente');

      expect(chegada.url).toBe('/portal');
      expect(chegada.tela).toContain('acesso ao MedVoice está pronto');
    });

    it('/portal/meus-dados como paciente mostra a tela própria dos dados, carregada sob demanda', async () => {
      const chegada = await navegar('/portal/meus-dados', 'paciente');

      expect(chegada.url).toBe('/portal/meus-dados');
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-meus-dados');
      expect(chegada.tela).not.toContain('acesso ao MedVoice está pronto');
    });

    it('/portal/exames como paciente mostra a tela dos exames, carregada sob demanda', async () => {
      const chegada = await navegar('/portal/exames', 'paciente');

      expect(chegada.url).toBe('/portal/exames');
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-meus-exames');
    });

    it('/url-invalida mostra o 404 com o botão de voltar ao início', async () => {
      const chegada = await navegar('/url-invalida', 'medico');
      const voltar = chegada.harness.routeNativeElement?.querySelector('a.mv-botao');

      expect(chegada.tela).toContain('Página não encontrada');
      expect(voltar?.textContent).toContain('Voltar ao início');
      expect(voltar?.getAttribute('href')).toBe('/');
    });
  });

  describe('endereço antigo do processamento', () => {
    it.each([
      ['/patients/5/consultations/9/process?origem=agenda', '/patients/5/consultations/9/report?origem=agenda'],
      ['/patients/5/consultations/9/process', '/patients/5/consultations/9/report']
    ])('%s como médico termina em %s, na tela do laudo', async (url, destino) => {
      const chegada = await navegar(url, 'medico');

      expect(chegada.url).toBe(destino);
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-consultation-report');
    });

    it.each(['recepcionista', 'paciente'] as const)('/process como %s segue a regra do laudo e chega em /sem-acesso', async role => {
      expect((await navegar('/patients/5/consultations/9/process?origem=agenda', role)).url).toBe('/sem-acesso');
    });

    it('/process sem sessão leva a /login com o returnUrl do laudo, mantendo a origem', async () => {
      expect((await navegar('/patients/5/consultations/9/process?origem=agenda', null)).url)
        .toBe('/login?returnUrl=%2Fpatients%2F5%2Fconsultations%2F9%2Freport%3Forigem%3Dagenda');
    });
  });

  describe('meu perfil da equipe', () => {
    it.each(['medico', 'recepcionista'] as const)('/perfil como %s abre a tela própria, carregada sob demanda', async role => {
      const chegada = await navegar('/perfil', role);

      expect(chegada.url).toBe('/perfil');
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-meu-perfil');
    });

    it.each(['paciente', 'administrador'] as const)('/perfil como %s chega em /sem-acesso', async role => {
      expect((await navegar('/perfil', role)).url).toBe('/sem-acesso');
    });

    it('/perfil sem sessão leva a /login com returnUrl', async () => {
      expect((await navegar('/perfil', null)).url).toBe('/login?returnUrl=%2Fperfil');
    });
  });

  describe('raiz por papel', () => {
    it.each([
      ['medico', '/agenda'],
      ['recepcionista', '/agenda'],
      ['paciente', '/portal'],
      ['administrador', '/admin']
    ] as const)('/ como %s leva a %s', async (role, destino) => {
      expect((await navegar('/', role)).url).toBe(destino);
    });
  });

  describe('administrador', () => {
    it('/admin como administrador abre o painel, carregado sob demanda', async () => {
      const chegada = await navegar('/admin', 'administrador');

      expect(chegada.url).toBe('/admin');
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-admin-painel');
    });

    it.each(['medico', 'recepcionista', 'paciente'] as const)('/admin como %s chega em /sem-acesso', async role => {
      expect((await navegar('/admin', role)).url).toBe('/sem-acesso');
    });

    it('/admin/usuarios como administrador abre a gestão de usuários, carregada sob demanda', async () => {
      const chegada = await navegar('/admin/usuarios?role=medico', 'administrador');

      expect(chegada.url).toBe('/admin/usuarios?role=medico');
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-admin-usuarios');
    });

    it.each(['medico', 'recepcionista', 'paciente'] as const)('/admin/usuarios como %s chega em /sem-acesso', async role => {
      expect((await navegar('/admin/usuarios', role)).url).toBe('/sem-acesso');
    });

    it('/admin/especialidades como administrador abre a gestão de especialidades, carregada sob demanda', async () => {
      const chegada = await navegar('/admin/especialidades', 'administrador');

      expect(chegada.url).toBe('/admin/especialidades');
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-admin-especialidades');
    });

    it.each(['medico', 'recepcionista', 'paciente'] as const)('/admin/especialidades como %s chega em /sem-acesso', async role => {
      expect((await navegar('/admin/especialidades', role)).url).toBe('/sem-acesso');
    });

    it.each(['/admin/usuarios/novo', '/admin/usuarios/5/editar'])('%s como administrador abre o formulário da conta, carregado sob demanda', async url => {
      const chegada = await navegar(url, 'administrador');

      expect(chegada.url).toBe(url);
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-admin-conta');
    });

    it.each([
      ['/admin/usuarios/novo', 'medico'],
      ['/admin/usuarios/novo', 'recepcionista'],
      ['/admin/usuarios/5/editar', 'paciente'],
      ['/admin/usuarios/5/editar', 'recepcionista']
    ] as const)('%s como %s chega em /sem-acesso', async (url, role) => {
      expect((await navegar(url, role)).url).toBe('/sem-acesso');
    });

    it('/admin/usuarios/5/horarios como administrador abre os horários de atendimento, carregados sob demanda', async () => {
      const chegada = await navegar('/admin/usuarios/5/horarios', 'administrador');

      expect(chegada.url).toBe('/admin/usuarios/5/horarios');
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-admin-horarios');
    });

    it.each(['medico', 'recepcionista', 'paciente'] as const)('/admin/usuarios/5/horarios como %s chega em /sem-acesso', async role => {
      expect((await navegar('/admin/usuarios/5/horarios', role)).url).toBe('/sem-acesso');
    });

    it('/admin sem sessão leva a /login com returnUrl', async () => {
      expect((await navegar('/admin', null)).url).toBe('/login?returnUrl=%2Fadmin');
    });

    it.each(ROTAS_CLINICAS)('%s como administrador chega em /sem-acesso', async url => {
      const chegada = await navegar(url, 'administrador');

      expect(chegada.url).toBe('/sem-acesso');
      expect(chegada.tela).toContain('Seu perfil não tem acesso a esta área');
    });

    it.each(['/patients', '/patients/new', '/patients/edit/5'])('%s como administrador abre o cadastro de pacientes', async url => {
      expect((await navegar(url, 'administrador')).url).toBe(url);
    });

    it('/patients/5 como administrador vai para a edição do cadastro, nunca para o perfil clínico', async () => {
      const chegada = await navegar('/patients/5', 'administrador');

      expect(chegada.url).toBe('/patients/edit/5');
      expect(chegada.harness.routeNativeElement?.tagName.toLowerCase()).toBe('app-patient-form');
    });

    it('a lista do que o administrador abre existe na tabela de rotas', () => {
      for (const caminho of PERMITIDAS_AO_ADMINISTRADOR) expect(CAMINHOS_DAS_ROTAS).toContain(caminho);
    });

    // falha fechada: rota nova sem papelGuard que liste o administrador deixa ele entrar e derruba este teste
    it.each(CAMINHOS_DAS_ROTAS)('%s: o administrador só fica nas rotas permitidas a ele', async caminho => {
      const chegada = await navegar(caminho, 'administrador');

      expect(chegada.url === caminho).toBe(PERMITIDAS_AO_ADMINISTRADOR.has(caminho));
    });
  });

  describe('matriz de telas por perfil', () => {
    it('/patients como paciente mostra "Seu perfil não tem acesso a esta área"', async () => {
      const chegada = await navegar('/patients', 'paciente');

      expect(chegada.url).toBe('/sem-acesso');
      expect(chegada.tela).toContain('Seu perfil não tem acesso a esta área');
    });

    it.each([
      ['/agenda', 'medico', '/agenda'],
      ['/agenda', 'recepcionista', '/agenda'],
      ['/agenda', 'paciente', '/agenda'],
      ['/agenda', null, '/login?returnUrl=%2Fagenda'],
      ['/agendar', 'paciente', '/agendar'],
      ['/agendar', 'recepcionista', '/agendar'],
      ['/agendar', 'medico', '/sem-acesso'],
      ['/agenda/5/reagendar', 'recepcionista', '/agenda/5/reagendar'],
      ['/agenda/5/reagendar', 'medico', '/sem-acesso'],
      ['/agenda/5/reagendar', 'paciente', '/sem-acesso'],
      ['/agenda/5/reagendar', null, '/login?returnUrl=%2Fagenda%2F5%2Freagendar'],
      ['/buscar-laudos', 'medico', '/buscar-laudos'],
      ['/buscar-laudos', 'recepcionista', '/sem-acesso'],
      ['/buscar-laudos', 'paciente', '/sem-acesso'],
      ['/buscar-laudos', null, '/login?returnUrl=%2Fbuscar-laudos'],
      ['/patients', 'recepcionista', '/patients'],
      ['/patients/new', 'recepcionista', '/patients/new'],
      ['/patients/edit/5', 'recepcionista', '/patients/edit/5'],
      ['/patients/5', 'recepcionista', '/patients/edit/5'],
      ['/patients/5', 'medico', '/patients/5'],
      ['/patients/5/consultations/new', 'recepcionista', '/sem-acesso'],
      ['/patients/5/consultations/9/report', 'recepcionista', '/sem-acesso'],
      ['/patients/5/prescriptions/new', 'recepcionista', '/sem-acesso'],
      ['/patients/5/consultations/new', 'medico', '/patients/5/consultations/new'],
      ['/patients/5/consultations/import', 'medico', '/patients/5/consultations/import'],
      ['/patients/5/consultations/import', 'recepcionista', '/sem-acesso'],
      ['/patients/5/consultations/import', 'paciente', '/sem-acesso'],
      ['/patients/5/consultations/import', null, '/login?returnUrl=%2Fpatients%2F5%2Fconsultations%2Fimport'],
      ['/sem-acesso', null, '/login?returnUrl=%2Fsem-acesso'],
      ['/portal', 'medico', '/sem-acesso'],
      ['/portal', 'recepcionista', '/sem-acesso'],
      ['/portal', null, '/login?returnUrl=%2Fportal'],
      ['/portal/meus-dados', 'medico', '/sem-acesso'],
      ['/portal/meus-dados', 'recepcionista', '/sem-acesso'],
      ['/portal/meus-dados', null, '/login?returnUrl=%2Fportal%2Fmeus-dados'],
      ['/portal/exames', 'medico', '/sem-acesso'],
      ['/portal/exames', 'recepcionista', '/sem-acesso'],
      ['/portal/exames', null, '/login?returnUrl=%2Fportal%2Fexames']
    ] as const)('%s como %s chega em %s', async (url, role, destino) => {
      expect((await navegar(url, role)).url).toBe(destino);
    });
  });
});
