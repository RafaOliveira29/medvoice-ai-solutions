import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { ConsultationReportComponent } from './consultation-report.component';
import { LoginFormComponent } from '../../components/login-form/login-form.component';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const URL_DA_CONSULTA = `${API}/consultations/9`;
const LAUDO = '### Identificação\nPaciente adulto\n\n### Queixa principal\nDor de cabeça\n\n### História\nHá dois dias\n\n### Conduta\nRepouso\n';

const MEDICA: UsuarioSessao = { id: 7, name: 'Dra. Helena Martins', email: 'medica@medvoice.local', role: 'medico', specialty: 'clinica_geral', patient_id: null };
const OUTRO_MEDICO: UsuarioSessao = { ...MEDICA, id: 8, name: 'Dr. Paulo Lima', email: 'paulo@medvoice.local' };

describe('ConsultationReportComponent — sessão expirada ao salvar', () => {
  let fixture: ComponentFixture<ConsultationReportComponent>;
  let controle: HttpTestingController;
  let router: Router;

  beforeEach(async () => {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: MEDICA }));
    TestBed.configureTestingModule({
      imports: [ConsultationReportComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '3', consultationId: '9' }), queryParamMap: convertToParamMap({}) } } }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(ConsultationReportComponent);
    await fixture.whenStable();
    controle.expectOne(URL_DA_CONSULTA).flush({ id: 9, paciente_id: 3, data: '2026-10-15T10:00:00Z', status: 'finalizada', laudo: LAUDO });
    controle.expectOne(`${API}/patients/3/prescriptions`).flush([]);
    controle.expectOne(`${API}/consultations/9/prescriptions`).flush([]);
    await fixture.whenStable();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function botao(texto: string): HTMLButtonElement {
    const encontrado = Array.from(tela().querySelectorAll('button')).find(b => b.textContent?.includes(texto));
    if (!encontrado) throw new Error(`botão "${texto}" não encontrado`);
    return encontrado;
  }

  async function editarQueixa(texto: string): Promise<void> {
    botao('Editar Documento').click();
    await fixture.whenStable();
    const queixa = tela().querySelectorAll('textarea')[1];
    queixa.value = texto;
    queixa.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  function pedidoDeSalvar(): TestRequest {
    return controle.expectOne(pedido => pedido.method === 'PUT' && pedido.url === URL_DA_CONSULTA);
  }

  async function salvarComSessaoVencida(): Promise<void> {
    botao('Salvar Alterações').click();
    pedidoDeSalvar().flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
  }

  async function entrarDeNovo(usuario: UsuarioSessao): Promise<void> {
    const formulario = fixture.debugElement.query(By.directive(LoginFormComponent)).componentInstance as LoginFormComponent;
    formulario.loginForm.setValue({ email: usuario.email, password: crypto.randomUUID() });
    formulario.onSubmit();
    controle.expectOne(`${API}/auth/login`).flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario });
    await fixture.whenStable();
  }

  it('401 ao salvar mantém o texto na tela e mostra a mensagem e o login, sem navegar', async () => {
    await editarQueixa('Dor de cabeça há três dias, piora à noite');

    await salvarComSessaoVencida();

    expect(tela().textContent).toContain('Sua sessão expirou, entre novamente para salvar.');
    expect(tela().querySelector('app-login-form')).toBeTruthy();
    expect(tela().querySelectorAll('textarea')[1].value).toBe('Dor de cabeça há três dias, piora à noite');
    expect(botao('Salvar Alterações').disabled).toBe(true);
    expect(TestBed.inject(AuthService).logado()).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('entrando de novo com a mesma conta, salva o mesmo texto num único PUT', async () => {
    await editarQueixa('Dor de cabeça há três dias, piora à noite');
    await salvarComSessaoVencida();

    await entrarDeNovo(MEDICA);
    const pedido = pedidoDeSalvar();
    expect(pedido.request.body).toEqual({
      laudo: LAUDO.replace('Dor de cabeça', 'Dor de cabeça há três dias, piora à noite'),
      prescription_ids: []
    });
    pedido.flush({ id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-15T10:00:00Z', status: 'finalizada' });
    await fixture.whenStable();

    expect(tela().querySelector('app-session-expired')).toBeNull();
    expect(tela().textContent).toContain('Laudo atualizado com sucesso.');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('entrando com outra conta, não salva sozinho: o texto fica e o Salvar volta a valer', async () => {
    await editarQueixa('Texto da Dra. Helena');
    await salvarComSessaoVencida();

    await entrarDeNovo(OUTRO_MEDICO);

    controle.expectNone(pedido => pedido.method === 'PUT');
    expect(tela().querySelector('app-session-expired')).toBeNull();
    expect(tela().querySelector('.save-notice')?.textContent).toContain('Você entrou com outra conta');
    expect(tela().querySelectorAll('textarea')[1].value).toBe('Texto da Dra. Helena');
    expect(botao('Salvar Alterações').disabled).toBe(false);

    botao('Salvar Alterações').click();
    pedidoDeSalvar().flush({ id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-15T10:00:00Z', status: 'finalizada' });
    await fixture.whenStable();
    expect(tela().textContent).toContain('Laudo atualizado com sucesso.');
  });

  it('erro que não é de sessão avisa que não salvou, sem o painel de login', async () => {
    await editarQueixa('Texto qualquer');

    botao('Salvar Alterações').click();
    pedidoDeSalvar().flush({ detail: 'Erro interno' }, { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(tela().querySelector('app-session-expired')).toBeNull();
    expect(tela().querySelector('.save-notice')?.textContent).toContain('Não foi possível salvar o laudo.');
    expect(tela().querySelectorAll('textarea')[1].value).toBe('Texto qualquer');
  });
});

describe('ConsultationReportComponent — voltar', () => {
  async function botaoDeVoltar(query: Record<string, string>): Promise<{ botao: HTMLButtonElement; router: Router }> {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: MEDICA }));
    TestBed.configureTestingModule({
      imports: [ConsultationReportComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '3', consultationId: '9' }), queryParamMap: convertToParamMap(query) } } }
      ]
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ConsultationReportComponent);
    await fixture.whenStable();
    return { botao: (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.back-btn')!, router };
  }

  afterEach(() => {
    sessionStorage.clear();
  });

  it.each([
    [{ origem: 'agenda' }, 'Voltar à Agenda', ['/agenda']],
    [{}, 'Voltar para Prontuário', ['/patients', 3]],
    [{ origem: 'https://exemplo.invalid' }, 'Voltar para Prontuário', ['/patients', 3]],
    [{ origem: '/login' }, 'Voltar para Prontuário', ['/patients', 3]]
  ])('com %j, o botão é "%s" e leva ao destino fixo', async (query, rotulo, destino) => {
    const { botao, router } = await botaoDeVoltar(query);

    expect(botao.textContent?.trim()).toBe(rotulo);
    botao.click();

    expect(router.navigate).toHaveBeenCalledWith(destino);
  });
});
