import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { ConsultationReportComponent, MENSAGEM_DO_LAUDO_VAZIO, MENSAGEM_DO_TITULO } from './consultation-report.component';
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

  it('entrando de novo com a mesma conta, o PUT único leva também o título editado', async () => {
    await editarQueixa('Dor de cabeça há três dias');
    const titulo = tela().querySelector<HTMLInputElement>('#titulo-do-laudo')!;
    titulo.value = 'Retorno de cefaleia';
    titulo.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    await salvarComSessaoVencida();

    await entrarDeNovo(MEDICA);

    const pedido = pedidoDeSalvar();
    expect(pedido.request.body.titulo).toBe('Retorno de cefaleia');
    pedido.flush({ id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-15T10:00:00Z', status: 'finalizada', titulo: 'Retorno de cefaleia' });
    await fixture.whenStable();
    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Retorno de cefaleia');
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

describe('ConsultationReportComponent — por origem do laudo', () => {
  const TEXTO_EXTERNO = 'Paciente com dor torácica atípica.\n\n### Observação\nConduta: repouso e retorno em 30 dias.';
  const IMPORTADO = {
    id: 9, paciente_id: 3, medico_id: 7, data: '2019-05-20T15:00:00Z', status: 'finalizada', origem: 'importado',
    titulo: 'Avaliação cardiológica', clinica_origem: 'Clínica São Lucas', medico_externo: 'Dr. Souza', data_documento: '2019-05-20', laudo: TEXTO_EXTERNO
  };
  const DE_IA = { id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-15T10:00:00Z', status: 'finalizada', origem: 'ia_local', titulo: 'Laudo Médico Gerado por IA', laudo: LAUDO };
  const RECEITA = { id: 4, paciente_id: 3, medico_id: 7, titulo: 'Receita de losartana', conteudo: 'Losartana 50 mg' };

  let fixture: ComponentFixture<ConsultationReportComponent>;
  let controle: HttpTestingController;

  beforeEach(() => {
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
    fixture = TestBed.createComponent(ConsultationReportComponent);
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function rotulos(): string[] {
    return Array.from(tela().querySelectorAll('.header-actions button')).map(b => b.textContent?.trim() ?? '');
  }

  function marca(): string | undefined {
    return tela().querySelector('.brand')?.textContent?.trim();
  }

  async function abrir(consulta: object, vinculadas: object[] = []): Promise<void> {
    await fixture.whenStable();
    controle.expectOne(URL_DA_CONSULTA).flush(consulta);
    controle.expectOne(`${API}/patients/3/prescriptions`).flush([RECEITA]);
    controle.expectOne(`${API}/consultations/9/prescriptions`).flush(vinculadas);
    await fixture.whenStable();
  }

  describe('importado por PDF', () => {
    const COM_PDF = { ...IMPORTADO, tem_arquivo: true, nome_original: 'eco-2019.pdf' };

    function botaoBaixar(): HTMLButtonElement | null {
      return tela().querySelector<HTMLButtonElement>('.arquivo-original__baixar');
    }

    it('mostra o nome do arquivo e o botão de baixar', async () => {
      await abrir(COM_PDF);

      expect(tela().querySelector('.arquivo-original__nome')?.textContent).toContain('eco-2019.pdf');
      expect(botaoBaixar()?.textContent).toContain('Baixar PDF');
    });

    it('PDF sem texto: diz para baixar o arquivo, sem a folha vazia nem o aviso da IA', async () => {
      await abrir({ ...COM_PDF, laudo: null });

      expect(tela().querySelector('.sem-texto')?.textContent).toContain('Este PDF não tem texto pesquisável; baixe o arquivo para ler.');
      expect(tela().querySelector('.texto-externo')).toBeNull();
      expect(tela().textContent).not.toContain('Laudo não disponível');
    });

    it('o importado como texto, sem arquivo, não mostra o botão nem o aviso de PDF sem texto', async () => {
      await abrir(IMPORTADO);

      expect(botaoBaixar()).toBeNull();
      expect(tela().querySelector('.sem-texto')).toBeNull();
    });

    it('baixar pede o PDF com a sessão e o salva com o nome do laudo', async () => {
      const criar = vi.fn(() => 'blob:laudo');
      Object.assign(URL, { createObjectURL: criar, revokeObjectURL: vi.fn() });
      const nomes: string[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        nomes.push(this.download);
      });
      await abrir(COM_PDF);

      botaoBaixar()!.click();
      await fixture.whenStable();
      const pedido = controle.expectOne(`${API}/consultations/9/arquivo`);
      expect(pedido.request.responseType).toBe('blob');
      expect(pedido.request.headers.get('Authorization')).toMatch(/^Bearer /);
      expect(botaoBaixar()?.disabled).toBe(true);
      pedido.flush(new Blob(['%PDF-1.4']));
      await fixture.whenStable();

      expect(nomes).toEqual(['laudo-importado-9.pdf']);
      expect(botaoBaixar()?.disabled).toBe(false);
    });

    it('404 no download avisa na tela e deixa tentar de novo', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await abrir(COM_PDF);

      botaoBaixar()!.click();
      await fixture.whenStable();
      controle.expectOne(`${API}/consultations/9/arquivo`).flush(new Blob([]), { status: 404, statusText: 'Not Found' });
      await fixture.whenStable();

      expect(tela().querySelector('.erro-download')?.textContent).toContain('O PDF deste laudo não foi encontrado.');
      expect(botaoBaixar()?.disabled).toBe(false);
    });
  });

  describe('importado', () => {
    it('abre com o texto inteiro visível, com as quebras de linha e os títulos do próprio documento', async () => {
      await abrir(IMPORTADO);
      const texto = tela().querySelector('.texto-externo')!;

      expect(texto.textContent).toBe(TEXTO_EXTERNO);
      expect(getComputedStyle(texto).whiteSpace).toBe('pre-wrap');
      expect(tela().textContent).not.toContain('Laudo não disponível');
      expect(tela().textContent).not.toContain('Queixa Principal');
    });

    it('mostra o texto como texto, sem interpretar marcação', async () => {
      await abrir({ ...IMPORTADO, laudo: '<img src=x onerror=alert(1)> <b>negrito</b> texto do laudo' });
      const texto = tela().querySelector('.texto-externo')!;

      expect(texto.children.length).toBe(0);
      expect(texto.textContent).toContain('<b>negrito</b>');
    });

    it('diz de onde veio: clínica na marca, título, médico e data do documento, sem o selo de IA e sem emissão de hoje', async () => {
      await abrir(IMPORTADO);
      const procedencia = tela().querySelector('.procedencia')!.textContent;

      expect(marca()).toBe('Laudo Externo — Clínica São Lucas');
      expect(procedencia).toContain('Avaliação cardiológica');
      expect(procedencia).toContain('Clínica São Lucas');
      expect(procedencia).toContain('Dr. Souza');
      expect(procedencia).toContain('20/05/2019');
      expect(tela().querySelector('.doc-meta')?.textContent).toContain('Documento: 20/05/2019');
      expect(tela().textContent).not.toContain('Gerado por IA');
      expect(tela().textContent).not.toContain('Emissão');
    });

    it('sem médico externo, a linha não aparece', async () => {
      await abrir({ ...IMPORTADO, medico_externo: null });

      expect(tela().querySelector('.procedencia')?.textContent).not.toContain('Médico que assinou');
    });

    it('não tem Editar nem campo de edição, e segue imprimível', async () => {
      await abrir(IMPORTADO);

      expect(rotulos()).toEqual(['Imprimir']);
      expect(tela().querySelector('textarea')).toBeNull();
    });

    it('não tem a linha de assinatura do médico do sistema', async () => {
      await abrir(IMPORTADO);

      expect(tela().querySelector('.doc-footer')).toBeNull();
    });

    it('nenhum caminho da tela manda PUT: nem salvar nem entrar em edição fazem nada', async () => {
      await abrir(IMPORTADO);
      const componente = fixture.componentInstance;

      componente.toggleEdit();
      componente.saveReport();
      componente.resumeAfterLogin(MEDICA);
      await fixture.whenStable();

      expect(componente.isEditing()).toBe(false);
      expect(componente.isSaving()).toBe(false);
      controle.expectNone(pedido => pedido.method === 'PUT');
    });

    it('mostra as receitas vinculadas só para leitura', async () => {
      await abrir(IMPORTADO, [RECEITA]);

      expect(tela().querySelector('.rx-chip')?.textContent).toContain('Receita de losartana');
      expect(tela().querySelector('input[type="checkbox"]')).toBeNull();
      expect(tela().querySelector('.rx-orientacao')).toBeNull();
    });

    it('sem receita vinculada, orienta a vincular pela receita', async () => {
      await abrir(IMPORTADO);

      expect(tela().querySelector('.rx-empty')?.textContent).toContain('Nenhuma receita vinculada a este laudo.');
      expect(tela().querySelector('.rx-orientacao')?.textContent).toContain('abra a receita no Receituário');
    });

    it('o Imprimir abre a impressão', async () => {
      const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
      await abrir(IMPORTADO);

      (tela().querySelector('.header-actions button') as HTMLButtonElement).click();

      expect(imprimir).toHaveBeenCalledOnce();
    });
  });

  describe('enquanto carrega', () => {
    it('não oferece Editar, não diz que é da IA nem que não há laudo', async () => {
      await fixture.whenStable();

      expect(rotulos()).toEqual([]);
      expect(marca()).toBe('Laudo Médico');
      expect(tela().textContent).not.toContain('Laudo não disponível');

      controle.expectOne(URL_DA_CONSULTA).flush(IMPORTADO);
      controle.expectOne(`${API}/patients/3/prescriptions`).flush([]);
      controle.expectOne(`${API}/consultations/9/prescriptions`).flush([]);
    });

    it('nada salva antes de a resposta dizer a origem do laudo', async () => {
      await fixture.whenStable();

      fixture.componentInstance.saveReport();

      controle.expectNone(pedido => pedido.method === 'PUT');
      controle.expectOne(URL_DA_CONSULTA).flush(IMPORTADO);
      controle.expectOne(`${API}/patients/3/prescriptions`).flush([]);
      controle.expectOne(`${API}/consultations/9/prescriptions`).flush([]);
    });
  });

  describe('gerado pela IA', () => {
    it.each([
      ['ia_local', DE_IA],
      ['sem origem na resposta', { ...DE_IA, origem: undefined }]
    ])('%s: segue com as 4 seções, Editar, assinatura e o selo de IA', async (_caso, consulta) => {
      await abrir(consulta);

      expect(marca()).toBe('Laudo Médico Gerado por IA');
      expect(rotulos()).toEqual(['Imprimir', 'Editar Documento']);
      expect(Array.from(tela().querySelectorAll('.doc-section h3')).map(h => h.textContent)).toEqual(['Identificação', 'Queixa Principal', 'História da Moléstia Atual (HMA)', 'Conduta Clínica', 'Receituário']);
      expect(tela().textContent).toContain('Dor de cabeça');
      expect(tela().querySelector('.doc-footer')?.textContent).toContain('Assinatura do Médico');
      expect(tela().querySelector('.doc-meta')?.textContent).toContain('Emissão');
      expect(tela().querySelector('.procedencia')).toBeNull();
      expect(tela().querySelector('.rx-orientacao')).toBeNull();
    });

    it('salvar segue mandando o laudo remontado no PUT', async () => {
      await abrir(DE_IA);

      fixture.componentInstance.toggleEdit();
      await fixture.whenStable();
      fixture.componentInstance.saveReport();

      const pedido = controle.expectOne(requisicao => requisicao.method === 'PUT' && requisicao.url === URL_DA_CONSULTA);
      expect(pedido.request.body).toEqual({ laudo: LAUDO, prescription_ids: [] });
      pedido.flush(DE_IA);
    });

    it('se a leitura falhar, segue a tela de laudo indisponível, com Editar', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await fixture.whenStable();
      controle.expectOne(URL_DA_CONSULTA).flush({ detail: 'Erro' }, { status: 500, statusText: 'Erro' });
      controle.expectOne(`${API}/patients/3/prescriptions`).flush([]);
      controle.expectOne(`${API}/consultations/9/prescriptions`).flush([]);
      await fixture.whenStable();

      expect(tela().textContent).toContain('Laudo não disponível');
      expect(rotulos()).toEqual(['Editar Documento']);
    });
  });

  describe('título do laudo', () => {
    function campoDoTitulo(): HTMLInputElement {
      return tela().querySelector<HTMLInputElement>('#titulo-do-laudo')!;
    }

    function erroDoTitulo(): string | undefined {
      return tela().querySelector('.campo-titulo__erro')?.textContent?.trim();
    }

    function pedidoDeSalvar(): TestRequest {
      return controle.expectOne(requisicao => requisicao.method === 'PUT' && requisicao.url === URL_DA_CONSULTA);
    }

    async function editarTitulo(valor: string): Promise<void> {
      if (!campoDoTitulo()) {
        (Array.from(tela().querySelectorAll('.header-actions button')).find(b => b.textContent?.includes('Editar Documento')) as HTMLButtonElement).click();
        await fixture.whenStable();
      }
      campoDoTitulo().value = valor;
      campoDoTitulo().dispatchEvent(new Event('input'));
      await fixture.whenStable();
    }

    async function salvar(): Promise<void> {
      (Array.from(tela().querySelectorAll('.header-actions button')).find(b => b.textContent?.includes('Salvar Alterações')) as HTMLButtonElement).click();
      await fixture.whenStable();
    }

    it('o topo mostra o título que veio do servidor', async () => {
      await abrir({ ...DE_IA, titulo: 'Retorno de hipertensão' });

      expect(marca()).toBe('Retorno de hipertensão');
      expect(tela().textContent).not.toContain('Gerado por IA');
    });

    it('sem título na resposta, o topo usa o título neutro, nunca o da IA', async () => {
      await abrir({ ...DE_IA, titulo: null });

      expect(marca()).toBe('Laudo Médico');
      expect(tela().textContent).not.toContain('Gerado por IA');
    });

    it('o título é mostrado como texto, sem interpretar marcação', async () => {
      await abrir({ ...DE_IA, titulo: '<b>Retorno</b>' });

      expect(marca()).toBe('<b>Retorno</b>');
      expect(tela().querySelector('.brand b')).toBeNull();
    });

    it('a edição abre com o título atual, o limite de 120 e o contador', async () => {
      await abrir(DE_IA);

      await editarTitulo('Laudo Médico Gerado por IA');

      expect(campoDoTitulo().maxLength).toBe(120);
      expect(tela().querySelector('.campo-titulo__contador')?.textContent?.trim()).toBe('26/120');
      expect(campoDoTitulo().getAttribute('aria-describedby')).toBe('titulo-do-laudo-contador');
      expect(campoDoTitulo().hasAttribute('aria-invalid')).toBe(false);
    });

    it('o título mudado vai no PUT sem os espaços das pontas, e o topo passa a mostrar o da resposta', async () => {
      await abrir(DE_IA);

      await editarTitulo('  Retorno de hipertensão  ');
      expect(tela().querySelector('.campo-titulo__contador')?.textContent?.trim()).toBe('26/120');
      await salvar();

      const pedido = pedidoDeSalvar();
      expect(pedido.request.body).toEqual({ titulo: 'Retorno de hipertensão', laudo: LAUDO, prescription_ids: [] });
      pedido.flush({ ...DE_IA, titulo: 'Retorno de hipertensão' });
      await fixture.whenStable();

      expect(campoDoTitulo()).toBeNull();
      expect(marca()).toBe('Retorno de hipertensão');
    });

    it.each([
      ['2 caracteres', 'AB'],
      ['120 caracteres', 'x'.repeat(120)]
    ])('o título com %s é aceito', async (_caso, valor) => {
      await abrir(DE_IA);

      await editarTitulo(valor);
      await salvar();

      expect(pedidoDeSalvar().request.body.titulo).toBe(valor);
      expect(erroDoTitulo()).toBeUndefined();
    });

    it.each([
      ['1 caractere', 'A'],
      ['121 caracteres', 'x'.repeat(121)],
      ['só espaços', '   '],
      ['vazio', '']
    ])('título com %s: nada sai e a mensagem aparece no campo; digitar de novo a apaga', async (_caso, valor) => {
      await abrir(DE_IA);

      await editarTitulo(valor);
      await salvar();

      controle.expectNone(requisicao => requisicao.method === 'PUT');
      expect(erroDoTitulo()).toBe(MENSAGEM_DO_TITULO);
      expect(campoDoTitulo().getAttribute('aria-invalid')).toBe('true');
      expect(campoDoTitulo().getAttribute('aria-describedby')).toBe('titulo-do-laudo-erro titulo-do-laudo-contador');

      await editarTitulo('Retorno');
      expect(erroDoTitulo()).toBeUndefined();
    });

    it('o 422 do servidor no título mostra a mensagem no campo e mantém o texto, sem o aviso genérico', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await abrir(DE_IA);

      await editarTitulo('Retorno de hipertensão');
      await salvar();
      pedidoDeSalvar().flush({ detail: [{ loc: ['body', 'titulo'], msg: 'String should have at most 120 characters', type: 'string_too_long' }] }, { status: 422, statusText: 'Unprocessable Entity' });
      await fixture.whenStable();

      expect(erroDoTitulo()).toBe(MENSAGEM_DO_TITULO);
      expect(campoDoTitulo().value).toBe('Retorno de hipertensão');
      expect(tela().querySelector('.save-notice')).toBeNull();
      expect(marca()).toBe('Laudo Médico Gerado por IA');
    });

    it('o 422 de outro campo segue o aviso genérico, sem marcar o título', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await abrir(DE_IA);

      await editarTitulo('Retorno de hipertensão');
      await salvar();
      pedidoDeSalvar().flush({ detail: [{ loc: ['body', 'laudo'], msg: 'Too long', type: 'string_too_long' }] }, { status: 422, statusText: 'Unprocessable Entity' });
      await fixture.whenStable();

      expect(erroDoTitulo()).toBeUndefined();
      expect(tela().querySelector('.save-notice')?.textContent).toContain('Não foi possível salvar o laudo.');
    });

    it('numa consulta antiga sem título, salvar o laudo com o campo vazio não exige título nem o manda', async () => {
      await abrir({ ...DE_IA, titulo: null });

      await editarTitulo('');
      await salvar();

      expect(pedidoDeSalvar().request.body).toEqual({ laudo: LAUDO, prescription_ids: [] });
    });

    it('o laudo importado não tem campo de título', async () => {
      await abrir(IMPORTADO);

      fixture.componentInstance.toggleEdit();
      await fixture.whenStable();

      expect(campoDoTitulo()).toBeNull();
    });
  });

  describe('aviso de verificação do laudo', () => {
    const NAO_APOIADO = { apoiado: false, secoes_sem_apoio: ['conduta'], numeros_sem_apoio: ['500'] };

    function aviso(): HTMLElement | null {
      return tela().querySelector<HTMLElement>('.aviso-verificacao');
    }

    function texto(elemento: HTMLElement | null): string {
      return (elemento?.textContent ?? '').replace(/\s+/g, ' ').trim();
    }

    it('sem apoio na transcrição: aviso de alerta dentro da folha, acima da Identificação, com a seção e o número', async () => {
      await abrir({ ...DE_IA, verificacao_laudo: NAO_APOIADO });

      const elemento = aviso();
      expect(elemento).not.toBeNull();
      expect(elemento!.getAttribute('role')).toBe('status');
      expect(elemento!.classList).toContain('mv-aviso');
      expect(elemento!.className).not.toMatch(/perigo/);
      expect(elemento!.querySelector('svg')).not.toBeNull();
      expect(texto(elemento)).toContain('Confira na transcrição: Conduta; número 500');
      expect(elemento!.closest('.document-paper')).not.toBeNull();
      const identificacao = tela().querySelector('.doc-section')!;
      expect(elemento!.compareDocumentPosition(identificacao) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('nomeia as quatro seções e usa "números" no plural', async () => {
      await abrir({ ...DE_IA, verificacao_laudo: { apoiado: false, secoes_sem_apoio: ['identificacao', 'queixa_principal', 'historia', 'conduta'], numeros_sem_apoio: ['500', '40'] } });

      expect(texto(aviso())).toContain('Confira na transcrição: Identificação, Queixa principal, História, Conduta; números 500, 40');
    });

    it('só números sem apoio: o aviso fala só deles', async () => {
      await abrir({ ...DE_IA, verificacao_laudo: { apoiado: false, secoes_sem_apoio: [], numeros_sem_apoio: ['38'] } });

      expect(texto(aviso())).toContain('Confira na transcrição: número 38');
    });

    it.each([
      ['apoiado', { apoiado: true, secoes_sem_apoio: [], numeros_sem_apoio: [] }],
      ['sem verificação (null)', null],
      ['sem o campo na resposta', undefined]
    ])('%s: sem aviso', async (_caso, verificacao) => {
      await abrir({ ...DE_IA, verificacao_laudo: verificacao });

      expect(aviso()).toBeNull();
      expect(tela().querySelector('.doc-section h3')?.textContent).toBe('Identificação');
    });

    it('laudo importado nunca mostra o aviso', async () => {
      await abrir({ ...IMPORTADO, verificacao_laudo: NAO_APOIADO });

      expect(aviso()).toBeNull();
    });

    it('continua na edição e some quando o PUT devolve a verificação nula', async () => {
      await abrir({ ...DE_IA, verificacao_laudo: NAO_APOIADO });

      fixture.componentInstance.toggleEdit();
      await fixture.whenStable();
      expect(tela().querySelector('textarea')).not.toBeNull();
      expect(aviso()).not.toBeNull();

      fixture.componentInstance.saveReport();
      controle.expectOne(requisicao => requisicao.method === 'PUT' && requisicao.url === URL_DA_CONSULTA).flush({ ...DE_IA, verificacao_laudo: null });
      await fixture.whenStable();

      expect(tela().querySelector('textarea')).toBeNull();
      expect(aviso()).toBeNull();
    });

    it('PUT que falha mantém o aviso', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await abrir({ ...DE_IA, verificacao_laudo: NAO_APOIADO });

      fixture.componentInstance.toggleEdit();
      await fixture.whenStable();
      fixture.componentInstance.saveReport();
      controle.expectOne(requisicao => requisicao.method === 'PUT' && requisicao.url === URL_DA_CONSULTA).flush({ detail: 'Erro interno' }, { status: 500, statusText: 'Internal Server Error' });
      await fixture.whenStable();

      expect(aviso()).not.toBeNull();
    });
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
    [{ origem: 'busca' }, 'Voltar à Busca', ['/buscar-laudos']],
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

describe('ConsultationReportComponent — enquanto a consulta processa', () => {
  const PROCESSANDO = { id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-15T10:00:00Z', status: 'processando', origem: 'ia_local' };

  let fixture: ComponentFixture<ConsultationReportComponent>;
  let controle: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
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
  });

  afterEach(() => {
    controle.verify();
    fixture.destroy();
    sessionStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function rotulos(): string[] {
    return Array.from(tela().querySelectorAll('.header-actions button')).map(b => b.textContent?.trim() ?? '');
  }

  async function abrir(consulta: object): Promise<void> {
    await fixture.whenStable();
    controle.expectOne(URL_DA_CONSULTA).flush(consulta);
    controle.expectOne(`${API}/patients/3/prescriptions`).flush([]);
    controle.expectOne(`${API}/consultations/9/prescriptions`).flush([]);
    await fixture.whenStable();
  }

  async function perguntar(resposta: object): Promise<void> {
    vi.advanceTimersByTime(2000);
    controle.expectOne(URL_DA_CONSULTA).flush(resposta);
    await fixture.whenStable();
  }

  it('abre com o esqueleto e as etapas, sem Editar, sem Imprimir e sem dizer que não há laudo', async () => {
    await abrir(PROCESSANDO);

    expect(tela().querySelectorAll('.andamento__esqueleto .andamento__secao')).toHaveLength(4);
    expect(tela().querySelector('.andamento__etapa--ativa')?.textContent).toContain('Transcrevendo o áudio');
    expect(rotulos()).toEqual([]);
    expect(tela().querySelector('.laudo-indisponivel')).toBeNull();
    expect(Array.from(tela().querySelectorAll('.doc-section h3')).map(titulo => titulo.textContent)).toEqual(['Receituário']);
  });

  it('o laudo aparece no lugar quando termina, sem navegar, com o aviso e o Editar', async () => {
    await abrir(PROCESSANDO);
    await perguntar({ ...PROCESSANDO, transcricao: 'Paciente relata dor de cabeça.' });
    expect(tela().querySelector('.andamento__etapa--ativa')?.textContent).toContain('Gerando o laudo');
    expect(tela().querySelector('.anuncio-do-laudo')?.textContent).toBe('');

    await perguntar({ ...PROCESSANDO, status: 'finalizada', laudo: LAUDO });

    expect(tela().querySelector('app-andamento-do-laudo')).toBeNull();
    expect(Array.from(tela().querySelectorAll('.doc-section p')).map(p => p.textContent?.trim())).toEqual(['Paciente adulto', 'Dor de cabeça', 'Há dois dias', 'Repouso']);
    expect(tela().querySelector('.anuncio-do-laudo')?.textContent).toBe('Laudo pronto.');
    expect(rotulos()).toEqual(['Imprimir', 'Editar Documento']);
    expect(router.navigate).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2000 * 5);
    controle.expectNone(URL_DA_CONSULTA);
  });

  it('a falha no meio mostra o cartão de hoje com o motivo', async () => {
    await abrir(PROCESSANDO);
    await perguntar({ ...PROCESSANDO, status: 'erro_processamento', erro_detalhe: 'laudo_cota' });

    expect(tela().querySelector('[role="alert"] h2')?.textContent).toBe('Falha no Processamento');
    expect(tela().querySelector('.erro-causa')?.textContent?.trim()).toBe('Cota do Gemini esgotada. Tente mais tarde.');
    expect(tela().querySelector('.andamento__esqueleto')).toBeNull();
    expect(tela().querySelector('.laudo-indisponivel')).toBeNull();
  });

  it('quem chega pelo histórico numa consulta que falhou vê o mesmo cartão, sem perguntar de novo sozinho', async () => {
    await abrir({ ...PROCESSANDO, status: 'erro_processamento', erro_detalhe: 'audio_ilegivel' });

    expect(tela().querySelector('.erro-causa')?.textContent?.trim()).toBe('O áudio não pôde ser lido. Grave novamente.');
    expect(tela().querySelector('.laudo-indisponivel')).toBeNull();
    vi.advanceTimersByTime(2000 * 3);
    controle.expectNone(URL_DA_CONSULTA);
  });

  it('a consulta finalizada abre como hoje, sem esqueleto e sem perguntar o andamento', async () => {
    await abrir({ ...PROCESSANDO, status: 'finalizada', laudo: LAUDO });

    expect(tela().querySelector('app-andamento-do-laudo')).toBeNull();
    expect(tela().querySelector('.anuncio-do-laudo')?.textContent).toBe('');
    expect(Array.from(tela().querySelectorAll('.doc-section h3')).map(titulo => titulo.textContent)).toEqual(['Identificação', 'Queixa Principal', 'História da Moléstia Atual (HMA)', 'Conduta Clínica', 'Receituário']);
    vi.advanceTimersByTime(2000 * 3);
    controle.expectNone(URL_DA_CONSULTA);
  });

  it('durante o andamento o topo mostra o título da consulta, e o do laudo pronto depois', async () => {
    await abrir({ ...PROCESSANDO, titulo: 'Consulta de retorno' });
    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Consulta de retorno');

    await perguntar({ ...PROCESSANDO, status: 'finalizada', laudo: LAUDO, titulo: 'Retorno de hipertensão' });

    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Retorno de hipertensão');
  });

  it('durante o andamento, sem título na resposta, o topo usa o neutro, nunca o da IA', async () => {
    await abrir(PROCESSANDO);

    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Laudo Médico');
    expect(tela().textContent).not.toContain('Gerado por IA');
  });

  it('o laudo importado nunca mostra o esqueleto nem pergunta o andamento', async () => {
    await abrir({ ...PROCESSANDO, origem: 'importado', clinica_origem: 'Clínica São Lucas', data_documento: '2019-05-20', laudo: 'Texto do documento.' });

    expect(tela().querySelector('app-andamento-do-laudo')).toBeNull();
    expect(tela().querySelector('app-laudo-externo')).toBeTruthy();
    vi.advanceTimersByTime(2000 * 3);
    controle.expectNone(URL_DA_CONSULTA);
  });
});

describe('ConsultationReportComponent — laudo escrito à mão', () => {
  const FALHA = {
    id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-15T10:00:00Z', status: 'erro_processamento', erro_detalhe: 'laudo_cota',
    origem: 'ia_local', titulo: 'Laudo Médico Gerado por IA', transcricao: 'Paciente relata dor de cabeça.', laudo_a_mao: false
  };
  const SEM_AUDIO = { ...FALHA, status: 'pendente', erro_detalhe: null, transcricao: null, audio_path: null };
  const A_MAO = { ...FALHA, status: 'finalizada', erro_detalhe: null, titulo: 'Laudo Médico', laudo_a_mao: true };

  let fixture: ComponentFixture<ConsultationReportComponent>;
  let controle: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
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
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(ConsultationReportComponent);
  });

  afterEach(() => {
    controle.verify();
    fixture.destroy();
    sessionStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function botao(texto: string): HTMLButtonElement {
    const encontrado = Array.from(tela().querySelectorAll('button')).find(b => b.textContent?.trim() === texto);
    if (!encontrado) throw new Error(`botão "${texto}" não encontrado`);
    return encontrado;
  }

  function rotulos(): string[] {
    return Array.from(tela().querySelectorAll('.header-actions button')).map(b => b.textContent?.trim() ?? '');
  }

  function campos(): HTMLTextAreaElement[] {
    return Array.from(tela().querySelectorAll<HTMLTextAreaElement>('textarea'));
  }

  function titulo(): HTMLInputElement {
    return tela().querySelector<HTMLInputElement>('#titulo-do-laudo')!;
  }

  async function abrir(consulta: object): Promise<void> {
    await fixture.whenStable();
    controle.expectOne(URL_DA_CONSULTA).flush(consulta);
    controle.expectOne(`${API}/patients/3/prescriptions`).flush([]);
    controle.expectOne(`${API}/consultations/9/prescriptions`).flush([]);
    await fixture.whenStable();
  }

  async function escrever(indice: number, texto: string): Promise<void> {
    campos()[indice].value = texto;
    campos()[indice].dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function escreverAMao(): Promise<void> {
    botao('Escrever o laudo à mão').click();
    await fixture.whenStable();
  }

  function pedidoDeSalvar(): TestRequest {
    return controle.expectOne(pedido => pedido.method === 'PUT' && pedido.url === URL_DA_CONSULTA);
  }

  it('o cartão da falha oferece escrever à mão, sem tirar o Tentar Novamente', async () => {
    await abrir(FALHA);

    expect(tela().querySelector('.andamento__falha h2')?.textContent).toBe('Falha no Processamento');
    expect(botao('Tentar Novamente')).toBeTruthy();
    expect(botao('Escrever o laudo à mão')).toBeTruthy();
    expect(rotulos()).toEqual([]);
  });

  it('escrever à mão abre as quatro seções vazias, com o título neutro e o topo sem IA', async () => {
    await abrir(FALHA);

    await escreverAMao();

    expect(tela().querySelector('app-andamento-do-laudo')).toBeNull();
    expect(campos().map(campo => campo.value)).toEqual(['', '', '', '']);
    expect(titulo().value).toBe('Laudo Médico');
    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Laudo Médico');
    expect(tela().querySelector('.aviso-a-mao')?.textContent).toContain('escrito pelo médico');
    expect(tela().textContent).not.toContain('Gerado por IA');
    expect(rotulos()).toEqual(['Cancelar', 'Salvar Alterações']);
  });

  it.each([
    ['vazias', ['', '', '', '']],
    ['só com espaços', ['  ', '\n', ' \t ', '']]
  ])('com as seções %s, não manda o PUT e pede ao menos uma seção', async (_caso, textos) => {
    await abrir(FALHA);
    await escreverAMao();
    for (const [indice, texto] of textos.entries()) await escrever(indice, texto);

    botao('Salvar Alterações').click();
    await fixture.whenStable();

    controle.expectNone(pedido => pedido.method === 'PUT');
    expect(tela().querySelector('.erro-do-laudo')?.textContent?.trim()).toBe(MENSAGEM_DO_LAUDO_VAZIO);
    expect(tela().querySelector('.erro-do-laudo')?.getAttribute('role')).toBe('alert');
  });

  it('com uma seção escrita, salva pelo PUT sem o título neutro e mostra o laudo identificado como escrito pelo médico', async () => {
    await abrir(FALHA);
    await escreverAMao();
    await escrever(3, 'Repouso e retorno em 7 dias');

    botao('Salvar Alterações').click();
    const pedido = pedidoDeSalvar();
    expect(pedido.request.body).toEqual({
      laudo: '### Identificação\n\n\n### Queixa principal\n\n\n### História\n\n\n### Conduta\nRepouso e retorno em 7 dias\n',
      prescription_ids: []
    });
    pedido.flush({ ...A_MAO, laudo: pedido.request.body.laudo });
    await fixture.whenStable();

    expect(tela().querySelector('.doc-body.editing')).toBeNull();
    expect(tela().querySelector('app-andamento-do-laudo')).toBeNull();
    expect(tela().querySelector('.pre-line')?.textContent).toBe('Repouso e retorno em 7 dias');
    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Laudo Médico');
    expect(tela().querySelector('.doc-meta__autoria')?.textContent?.trim()).toBe('Escrito pelo médico');
    expect(rotulos()).toEqual(['Imprimir', 'Editar Documento']);
    vi.advanceTimersByTime(2000 * 3);
    controle.expectNone(URL_DA_CONSULTA);
  });

  it('depois de salvo, editar e cancelar mantém o laudo, sem voltar ao cartão da falha', async () => {
    await abrir(FALHA);
    await escreverAMao();
    await escrever(0, 'Paciente adulto');
    botao('Salvar Alterações').click();
    const pedido = pedidoDeSalvar();
    pedido.flush({ ...A_MAO, laudo: pedido.request.body.laudo });
    await fixture.whenStable();

    botao('Editar Documento').click();
    await fixture.whenStable();
    expect(tela().querySelector('.aviso-a-mao')).toBeNull();
    botao('Cancelar').click();
    await fixture.whenStable();

    expect(tela().querySelector('app-andamento-do-laudo')).toBeNull();
    expect(tela().querySelector('.doc-section p')?.textContent).toBe('Paciente adulto');
    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Laudo Médico');
  });

  it('o título mudado no modo à mão vai no PUT', async () => {
    await abrir(FALHA);
    await escreverAMao();
    await escrever(0, 'Paciente adulto');
    titulo().value = ' Retorno de cefaleia ';
    titulo().dispatchEvent(new Event('input'));
    await fixture.whenStable();

    botao('Salvar Alterações').click();
    const pedido = pedidoDeSalvar();
    expect(pedido.request.body.titulo).toBe('Retorno de cefaleia');
    pedido.flush({ ...A_MAO, titulo: 'Retorno de cefaleia', laudo: pedido.request.body.laudo });
    await fixture.whenStable();

    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Retorno de cefaleia');
  });

  it('o 400 do servidor mostra a mesma mensagem junto do editor, sem o aviso genérico', async () => {
    await abrir(FALHA);
    await escreverAMao();
    await escrever(1, 'Dor de cabeça');

    botao('Salvar Alterações').click();
    pedidoDeSalvar().flush({ detail: MENSAGEM_DO_LAUDO_VAZIO }, { status: 400, statusText: 'Bad Request' });
    await fixture.whenStable();

    expect(tela().querySelector('.erro-do-laudo')?.textContent?.trim()).toBe(MENSAGEM_DO_LAUDO_VAZIO);
    expect(tela().querySelector('.save-notice')).toBeNull();
    expect(campos()[1].value).toBe('Dor de cabeça');
  });

  it('o 400 numa revisão de laudo da IA segue o aviso genérico', async () => {
    await abrir({ ...A_MAO, laudo_a_mao: false, titulo: 'Laudo Médico Gerado por IA', laudo: LAUDO });
    botao('Editar Documento').click();
    await fixture.whenStable();

    botao('Salvar Alterações').click();
    pedidoDeSalvar().flush({ detail: 'Recusado.' }, { status: 400, statusText: 'Bad Request' });
    await fixture.whenStable();

    expect(tela().querySelector('.erro-do-laudo')).toBeNull();
    expect(tela().querySelector('.save-notice')?.textContent).toContain('Não foi possível salvar o laudo');
  });

  it('cancelar volta ao cartão da falha com o motivo e o título do servidor', async () => {
    await abrir(FALHA);
    await escreverAMao();
    await escrever(0, 'Rascunho');

    botao('Cancelar').click();
    await fixture.whenStable();

    expect(tela().querySelector('.doc-body.editing')).toBeNull();
    expect(tela().querySelector('.erro-causa')?.textContent?.trim()).toBe('Cota do Gemini esgotada. Tente mais tarde.');
    expect(tela().querySelector('.brand')?.textContent?.trim()).toBe('Laudo Médico Gerado por IA');
    expect(rotulos()).toEqual([]);
    vi.advanceTimersByTime(2000 * 3);
    controle.expectNone(URL_DA_CONSULTA);
  });

  it('pendente sem áudio mostra o cartão próprio, sem andamento, sem Editar e sem perguntar de novo', async () => {
    await abrir(SEM_AUDIO);

    expect(tela().querySelector('.sem-audio h3')?.textContent).toBe('Esta consulta não tem áudio');
    expect(tela().querySelector('app-andamento-do-laudo')).toBeNull();
    expect(tela().querySelector('.laudo-indisponivel')).toBeNull();
    expect(rotulos()).toEqual([]);
    vi.advanceTimersByTime(2000 * 5);
    controle.expectNone(URL_DA_CONSULTA);
  });

  it('pendente sem áudio: o botão abre o editor vazio e cancelar volta ao cartão', async () => {
    await abrir(SEM_AUDIO);

    await escreverAMao();
    expect(campos().map(campo => campo.value)).toEqual(['', '', '', '']);
    expect(titulo().value).toBe('Laudo Médico');

    botao('Cancelar').click();
    await fixture.whenStable();
    expect(tela().querySelector('.sem-audio')).toBeTruthy();
  });

  it('pendente com áudio continua no andamento de hoje', async () => {
    await abrir({ ...SEM_AUDIO, audio_path: 'gravacao.webm' });

    expect(tela().querySelector('.sem-audio')).toBeNull();
    expect(tela().querySelector('.andamento__esqueleto')).toBeTruthy();
    vi.advanceTimersByTime(2000);
    controle.expectOne(URL_DA_CONSULTA).flush({ ...SEM_AUDIO, audio_path: 'gravacao.webm', status: 'processando' });
  });

  it('a identificação vem do laudo_a_mao do servidor', async () => {
    await abrir({ ...A_MAO, laudo: LAUDO });
    expect(tela().querySelector('.doc-meta__autoria')?.textContent?.trim()).toBe('Escrito pelo médico');
  });

  it('laudo finalizado sem laudo_a_mao não diz que foi escrito pelo médico', async () => {
    await abrir({ ...A_MAO, laudo_a_mao: false, laudo: LAUDO });
    expect(tela().querySelector('.doc-meta__autoria')).toBeNull();
  });

  it('se a resposta do PUT não marcar laudo_a_mao, a tela não deduz a autoria do status', async () => {
    await abrir(FALHA);
    await escreverAMao();
    await escrever(0, 'Paciente adulto');

    botao('Salvar Alterações').click();
    const pedido = pedidoDeSalvar();
    pedido.flush({ ...A_MAO, laudo_a_mao: false, laudo: pedido.request.body.laudo });
    await fixture.whenStable();

    expect(tela().querySelector('.doc-meta__autoria')).toBeNull();
  });
});

describe('ConsultationReportComponent — aberto pelo escrever sem gravar', () => {
  const SEM_AUDIO = { id: 9, paciente_id: 3, medico_id: 7, data: '2026-11-25T10:00:00Z', status: 'pendente', origem: 'ia_local', titulo: 'Laudo Médico Gerado por IA', audio_path: null, laudo_a_mao: false };

  let fixture: ComponentFixture<ConsultationReportComponent>;
  let controle: HttpTestingController;

  async function abrir(consulta: object, query: Record<string, string>): Promise<HTMLElement> {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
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
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ConsultationReportComponent);
    await fixture.whenStable();
    controle.expectOne(URL_DA_CONSULTA).flush(consulta);
    controle.expectOne(`${API}/patients/3/prescriptions`).flush([]);
    controle.expectOne(`${API}/consultations/9/prescriptions`).flush([]);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => {
    controle.verify();
    fixture.destroy();
    sessionStorage.clear();
    vi.useRealTimers();
  });

  it('com ?escrever=a-mao, a consulta sem áudio abre direto no editor vazio, com o título neutro', async () => {
    const tela = await abrir(SEM_AUDIO, { escrever: 'a-mao', origem: 'agenda' });

    expect(Array.from(tela.querySelectorAll<HTMLTextAreaElement>('.doc-body.editing textarea')).map(c => c.value)).toEqual(['', '', '', '']);
    expect(tela.querySelector<HTMLInputElement>('#titulo-do-laudo')?.value).toBe('Laudo Médico');
    expect(tela.querySelector('.aviso-a-mao')).toBeTruthy();
    expect(tela.querySelector('.back-btn')?.textContent?.trim()).toBe('Voltar à Agenda');
  });

  it('cancelar o editor aberto direto mostra o cartão da consulta sem áudio', async () => {
    const tela = await abrir(SEM_AUDIO, { escrever: 'a-mao' });

    Array.from(tela.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Cancelar')!.click();
    await fixture.whenStable();

    expect(tela.querySelector('.sem-audio')).toBeTruthy();
    expect(tela.querySelector('.doc-body.editing')).toBeNull();
  });

  it('o parâmetro não abre o editor numa consulta com falha', async () => {
    const tela = await abrir({ ...SEM_AUDIO, status: 'erro_processamento', audio_path: 'a.webm' }, { escrever: 'a-mao' });

    expect(tela.querySelector('.andamento__falha')).toBeTruthy();
    expect(tela.querySelector('.doc-body.editing')).toBeNull();
  });

  it('sem o parâmetro, a consulta sem áudio fica no cartão', async () => {
    const tela = await abrir(SEM_AUDIO, {});

    expect(tela.querySelector('.sem-audio')).toBeTruthy();
    expect(tela.querySelector('.doc-body.editing')).toBeNull();
  });
});
