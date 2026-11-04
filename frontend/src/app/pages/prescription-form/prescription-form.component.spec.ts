import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { PrescriptionFormComponent } from './prescription-form.component';
import { LoginFormComponent } from '../../components/login-form/login-form.component';
import { ConsultationService } from '../../services/consultation.service';
import { PrescriptionService } from '../../services/prescription.service';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { Consultation, ROTULO_STATUS_CONSULTA } from '../../models/consultation.model';
import { UsuarioSessao } from '../../models/auth.model';
import { STATUS_CONSULTA } from '../../models/enums';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const CINZA_NEUTRO = 'rgb(241, 245, 249)';

const CONSULTAS: Consultation[] = STATUS_CONSULTA.map((status, i) => ({
  id: i + 1,
  paciente_id: 3,
  medico_id: 7,
  data: '2026-10-15T10:00:00Z',
  status,
  origem: 'ia_local'
}));

const MEDICA: UsuarioSessao = { id: 7, name: 'Dra. Helena Martins', email: 'medica@medvoice.local', role: 'medico', specialty: 'clinica_geral', patient_id: null };
const OUTRO_MEDICO: UsuarioSessao = { ...MEDICA, id: 8, name: 'Dr. Paulo Lima', email: 'paulo@medvoice.local' };

describe('PrescriptionFormComponent', () => {
  async function renderizar(consultas: Consultation[] = CONSULTAS): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [PrescriptionFormComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '3' }) } } },
        { provide: ConsultationService, useValue: { getPatientConsultations: () => of(consultas) } },
        { provide: PrescriptionService, useValue: {} }
      ]
    });
    const fixture = TestBed.createComponent(PrescriptionFormComponent);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('lista os laudos vinculáveis com o rótulo do status, sem a consulta que falhou', async () => {
    const badges = Array.from((await renderizar()).querySelectorAll('.link-status'));

    expect(badges.map(b => b.textContent?.trim())).toEqual([
      ROTULO_STATUS_CONSULTA.pendente,
      ROTULO_STATUS_CONSULTA.processando,
      ROTULO_STATUS_CONSULTA.finalizada
    ]);
    expect(badges.map(b => b.textContent).join(' ')).not.toContain('_');
  });

  it('cada status listado tem cor própria', async () => {
    const fundos = Array.from((await renderizar()).querySelectorAll('.link-status'))
      .map(b => getComputedStyle(b).backgroundColor);

    expect(fundos).not.toContain(CINZA_NEUTRO);
    expect(new Set(fundos).size).toBe(fundos.length);
  });

  it('o laudo importado aparece com o título, a clínica e a data do documento, sem a hora que o sistema preencheu', async () => {
    const tela = await renderizar([{
      id: 11, paciente_id: 3, medico_id: 7, data: '2019-05-20T15:00:00Z', status: 'finalizada', origem: 'importado',
      titulo: 'Avaliação cardiológica', clinica_origem: 'Clínica São Lucas', data_documento: '2019-05-20',
      laudo: 'Paciente com dor torácica atípica. Queixa de cansaço.'
    }]);

    expect(tela.querySelector('.link-title')?.textContent?.trim()).toBe('Avaliação cardiológica');
    expect(tela.querySelector('.link-date')?.textContent?.trim()).toBe('Importado de Clínica São Lucas · 20/05/2019');
  });

  it('o laudo de IA segue com a queixa, o número da consulta, a data e a hora', async () => {
    const tela = await renderizar([{
      id: 12, paciente_id: 3, medico_id: 7, data: '2026-10-15T13:30:00Z', status: 'finalizada', origem: 'ia_local',
      laudo: '### Queixa principal\nDor de cabeça forte há dias\n'
    }]);

    expect(tela.querySelector('.link-title')?.textContent?.trim()).toBe('Dor de cabeça…');
    expect(tela.querySelector('.link-date')?.textContent?.trim()).toMatch(/^Consulta #12 · 15\/10\/2026 \d{2}:\d{2}$/);
  });
});

describe('PrescriptionFormComponent — sessão expirada ao salvar', () => {
  let fixture: ComponentFixture<PrescriptionFormComponent>;
  let controle: HttpTestingController;
  let router: Router;

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  async function abrir(parametros: Record<string, string>): Promise<void> {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: MEDICA }));
    TestBed.configureTestingModule({
      imports: [PrescriptionFormComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(parametros) } } }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PrescriptionFormComponent);
    await fixture.whenStable();
    controle.expectOne(`${API}/patients/3/consultations`).flush([]);
    if (parametros['prescriptionId']) {
      controle.expectOne(`${API}/prescriptions/${parametros['prescriptionId']}`)
        .flush({ id: 5, paciente_id: 3, titulo: 'Dipirona 500mg', conteudo: '1 comprimido de 6/6h', consultas: [] });
    }
    await fixture.whenStable();
  }

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function botaoSalvar(): HTMLButtonElement {
    const botao = Array.from(tela().querySelectorAll('button')).find(b => b.textContent?.includes('Salvar Receita'));
    if (!botao) throw new Error('botão "Salvar Receita" não encontrado');
    return botao;
  }

  async function escrever(titulo: string, conteudo: string): Promise<void> {
    const campoTitulo = tela().querySelector<HTMLInputElement>('input[type="text"]')!;
    const campoConteudo = tela().querySelector<HTMLTextAreaElement>('textarea')!;
    campoTitulo.value = titulo;
    campoTitulo.dispatchEvent(new Event('input'));
    campoConteudo.value = conteudo;
    campoConteudo.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  function pedidoDeSalvar(metodo: 'POST' | 'PUT'): TestRequest {
    const url = metodo === 'POST' ? `${API}/prescriptions/` : `${API}/prescriptions/5`;
    return controle.expectOne(pedido => pedido.method === metodo && pedido.url === url);
  }

  async function salvarComSessaoVencida(metodo: 'POST' | 'PUT'): Promise<void> {
    botaoSalvar().click();
    pedidoDeSalvar(metodo).flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
  }

  async function entrarDeNovo(usuario: UsuarioSessao): Promise<void> {
    const formulario = fixture.debugElement.query(By.directive(LoginFormComponent)).componentInstance as LoginFormComponent;
    formulario.loginForm.setValue({ email: usuario.email, password: crypto.randomUUID() });
    formulario.onSubmit();
    controle.expectOne(`${API}/auth/login`).flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario });
    await fixture.whenStable();
  }

  it('criar: o 401 mantém a receita na tela com o login; a mesma conta salva num único POST', async () => {
    await abrir({ id: '3' });
    await escrever('Amoxicilina 500mg', '1 cápsula de 8/8h por 7 dias');

    await salvarComSessaoVencida('POST');

    expect(tela().textContent).toContain('Sua sessão expirou, entre novamente para salvar.');
    expect(tela().querySelector('app-login-form')).toBeTruthy();
    expect(tela().querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe('Amoxicilina 500mg');
    expect(tela().querySelector('textarea')!.value).toBe('1 cápsula de 8/8h por 7 dias');
    expect(TestBed.inject(AuthService).logado()).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();

    await entrarDeNovo(MEDICA);
    const pedido = pedidoDeSalvar('POST');
    expect(pedido.request.body).toEqual({
      paciente_id: 3,
      titulo: 'Amoxicilina 500mg',
      conteudo: '1 cápsula de 8/8h por 7 dias',
      consultation_ids: []
    });
    pedido.flush({ id: 11, paciente_id: 3, medico_id: 7, titulo: 'Amoxicilina 500mg', conteudo: '1 cápsula de 8/8h por 7 dias' });
    await fixture.whenStable();

    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
  });

  it('editar: o 401 mantém a edição; a mesma conta salva num único PUT', async () => {
    await abrir({ id: '3', prescriptionId: '5' });
    await escrever('Dipirona 1g', '1 comprimido de 6/6h se dor');

    await salvarComSessaoVencida('PUT');

    expect(tela().textContent).toContain('Sua sessão expirou, entre novamente para salvar.');
    expect(tela().querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe('Dipirona 1g');

    await entrarDeNovo(MEDICA);
    const pedido = pedidoDeSalvar('PUT');
    expect(pedido.request.body).toEqual({ titulo: 'Dipirona 1g', conteudo: '1 comprimido de 6/6h se dor', consultation_ids: [] });
    pedido.flush({ id: 5, paciente_id: 3, medico_id: 7, titulo: 'Dipirona 1g', conteudo: '1 comprimido de 6/6h se dor' });
    await fixture.whenStable();

    expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
  });

  it('entrando com outra conta, não cria a receita sozinho: o texto fica e o Salvar volta a valer', async () => {
    await abrir({ id: '3' });
    await escrever('Amoxicilina 500mg', '1 cápsula de 8/8h por 7 dias');
    await salvarComSessaoVencida('POST');

    await entrarDeNovo(OUTRO_MEDICO);

    controle.expectNone(pedido => pedido.method === 'POST' && pedido.url === `${API}/prescriptions/`);
    expect(tela().querySelector('app-session-expired')).toBeNull();
    expect(tela().querySelector('.save-notice')?.textContent).toContain('Você entrou com outra conta');
    expect(tela().querySelector('textarea')!.value).toBe('1 cápsula de 8/8h por 7 dias');
    expect(botaoSalvar().disabled).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
