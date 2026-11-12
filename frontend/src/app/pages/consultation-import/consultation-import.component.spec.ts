import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { ConsultationImportComponent } from './consultation-import.component';
import { LoginFormComponent } from '../../components/login-form/login-form.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const URL_DA_IMPORTACAO = `${API}/patients/3/consultations/import`;
function pdf(): File {
  return new File(['%PDF-1.4 laudo'], 'eco-2019.pdf', { type: 'application/pdf' });
}
const AGORA = new Date(2026, 10, 3, 22, 30);

const MEDICA: UsuarioSessao = { id: 7, name: 'Dra. Helena Martins', email: 'medica@medvoice.local', role: 'medico', specialty: 'clinica_geral', patient_id: null };
const OUTRO_MEDICO: UsuarioSessao = { ...MEDICA, id: 8, name: 'Dr. Paulo Lima', email: 'paulo@medvoice.local' };

describe('ConsultationImportComponent', () => {
  let fixture: ComponentFixture<ConsultationImportComponent>;
  let controle: HttpTestingController;
  let router: Router;

  beforeEach(async () => {
    vi.useFakeTimers({ now: AGORA, toFake: ['Date'] });
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: MEDICA }));
    TestBed.configureTestingModule({
      imports: [ConsultationImportComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '3' }) } } }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    fixture = TestBed.createComponent(ConsultationImportComponent);
    await fixture.whenStable();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function erros(): string[] {
    return Array.from(tela().querySelectorAll('.error-message')).map(erro => erro.textContent?.trim() ?? '');
  }

  function aviso(): string | undefined {
    return tela().querySelector('.form-aviso')?.textContent?.trim();
  }

  async function digitar(campo: string, valor: string): Promise<void> {
    const entrada = tela().querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${campo}`)!;
    entrada.value = valor;
    entrada.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function escolherArquivo(arquivo: File | null): Promise<void> {
    const campo = tela().querySelector<HTMLInputElement>('#arquivo')!;
    Object.defineProperty(campo, 'files', { value: { item: () => arquivo, length: arquivo ? 1 : 0 }, configurable: true });
    campo.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  async function preencher(
    campos: Partial<Record<'titulo' | 'clinica_origem' | 'medico_externo' | 'data_documento', string>> = {},
    arquivo: File | null = pdf()
  ): Promise<void> {
    const valores = { titulo: 'Avaliação cardiológica', clinica_origem: 'Clínica São Lucas', medico_externo: '', data_documento: '2019-05-20', ...campos };
    for (const [campo, valor] of Object.entries(valores)) {
      await digitar(campo, valor);
    }
    if (arquivo) await escolherArquivo(arquivo);
  }

  function corpo(requisicao: TestRequest): FormData {
    return requisicao.request.body as FormData;
  }

  async function enviar(): Promise<void> {
    tela().querySelector<HTMLButtonElement>('.form-actions button[type="submit"]')!.click();
    await fixture.whenStable();
  }

  function pedido(): TestRequest {
    return controle.expectOne(URL_DA_IMPORTACAO);
  }

  async function responderComErro(status: number): Promise<void> {
    pedido().flush({ detail: 'recusado' }, { status, statusText: 'Erro' });
    await fixture.whenStable();
  }

  async function sessaoExpiradaAoEnviar(): Promise<void> {
    await preencher();
    await enviar();
    await responderComErro(401);
  }

  async function entrarDeNovo(usuario: UsuarioSessao): Promise<void> {
    const login = fixture.debugElement.query(By.directive(LoginFormComponent)).componentInstance as LoginFormComponent;
    login.autenticado.emit(usuario);
    await fixture.whenStable();
  }

  describe('envio', () => {
    it('manda o POST em multipart, com o PDF e os campos sem espaço nas bordas', async () => {
      await preencher({ titulo: '  Avaliação  ', clinica_origem: ' Clínica São Lucas ', medico_externo: ' Dr. Souza ' });
      await enviar();

      const requisicao = pedido();
      expect(requisicao.request.method).toBe('POST');
      const formulario = corpo(requisicao);
      expect(formulario).toBeInstanceOf(FormData);
      expect(formulario.get('file')).toBeInstanceOf(File);
      expect((formulario.get('file') as File).name).toBe('eco-2019.pdf');
      expect(formulario.get('titulo')).toBe('Avaliação');
      expect(formulario.get('clinica_origem')).toBe('Clínica São Lucas');
      expect(formulario.get('medico_externo')).toBe('Dr. Souza');
      expect(formulario.get('data_documento')).toBe('2019-05-20');
      expect(formulario.has('laudo')).toBe(false);
      requisicao.flush({ id: 11, paciente_id: 3, medico_id: 7, data: '2019-05-20T15:00:00Z', status: 'finalizada', origem: 'importado' }, { status: 201, statusText: 'Created' });
    });

    it('sem médico externo, o campo nem vai no formulário', async () => {
      await preencher({ medico_externo: '   ' });
      await enviar();

      const requisicao = pedido();
      expect(corpo(requisicao).has('medico_externo')).toBe(false);
      requisicao.flush({}, { status: 201, statusText: 'Created' });
    });

    it('mostra o nome e o tamanho do PDF escolhido', async () => {
      await preencher();

      expect(tela().querySelector('.arquivo-escolhido')?.textContent).toContain('eco-2019.pdf');
      expect(tela().querySelector('.arquivo-escolhido')?.textContent).toContain('KB');
    });

    it('com 201, volta ao prontuário, onde o laudo aparece no histórico', async () => {
      await preencher();
      await enviar();
      pedido().flush({}, { status: 201, statusText: 'Created' });

      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
    });

    it('dois envios seguidos mandam um POST só', async () => {
      await preencher();
      await enviar();
      await enviar();

      pedido().flush({}, { status: 201, statusText: 'Created' });
    });

    it('enquanto envia, o botão fica bloqueado e diz o que está fazendo', async () => {
      await preencher();
      await enviar();

      const botao = tela().querySelector<HTMLButtonElement>('.form-actions button[type="submit"]')!;
      expect(botao.disabled).toBe(true);
      expect(botao.textContent).toContain('Importando');
      pedido().flush({}, { status: 201, statusText: 'Created' });
    });
  });

  describe('validação', () => {
    it('sem preencher, mostra as mensagens dos obrigatórios e do PDF e não envia', async () => {
      await enviar();

      expect(erros()).toEqual([
        'Informe o título, de 2 a 120 caracteres.',
        'Informe a clínica, de 2 a 120 caracteres.',
        'Informe a data do documento, que não pode ser futura.',
        'Escolha o PDF do laudo.'
      ]);
      controle.expectNone(URL_DA_IMPORTACAO);
    });

    it('sem o PDF, o resto preenchido não basta', async () => {
      await preencher({}, null);
      await enviar();

      expect(erros()).toEqual(['Escolha o PDF do laudo.']);
      controle.expectNone(URL_DA_IMPORTACAO);
    });

    it('arquivo que não é PDF é recusado antes de enviar', async () => {
      await preencher({}, new File(['oi'], 'foto.png', { type: 'image/png' }));

      expect(erros()).toEqual(['Escolha um arquivo PDF.']);
      await enviar();
      controle.expectNone(URL_DA_IMPORTACAO);
    });

    it('PDF acima de 10 MB é recusado antes de enviar', async () => {
      const grande = new File(['%PDF'], 'grande.pdf', { type: 'application/pdf' });
      Object.defineProperty(grande, 'size', { value: 10 * 1024 * 1024 + 1 });
      await preencher({}, grande);
      await enviar();

      expect(erros()).toEqual(['O PDF passa de 10 MB. Escolha um arquivo menor.']);
      controle.expectNone(URL_DA_IMPORTACAO);
    });

    it('trocar por um PDF válido limpa o erro do arquivo', async () => {
      await preencher({}, new File(['oi'], 'foto.png', { type: 'image/png' }));
      await escolherArquivo(pdf());

      expect(erros()).toEqual([]);
    });

    it.each([
      ['titulo', 'A', 'Informe o título'],
      ['titulo', '   ', 'Informe o título'],
      ['titulo', 'x'.repeat(121), 'Informe o título'],
      ['clinica_origem', 'A', 'Informe a clínica'],
      ['clinica_origem', 'x'.repeat(121), 'Informe a clínica'],
      ['medico_externo', 'x'.repeat(121), 'máximo 120']
    ])('%s com o valor fora da regra é recusado', async (campo, valor, mensagem) => {
      await preencher({ [campo]: valor });
      await enviar();

      expect(erros().join(' ')).toContain(mensagem);
      controle.expectNone(URL_DA_IMPORTACAO);
    });

    it.each([
      ['titulo', 'AB'],
      ['titulo', 'x'.repeat(120)],
      ['clinica_origem', 'x'.repeat(120)],
      ['medico_externo', 'x'.repeat(120)]
    ])('%s no limite da regra passa', async (campo, valor) => {
      await preencher({ [campo]: valor });
      await enviar();

      expect(erros()).toEqual([]);
      pedido().flush({}, { status: 201, statusText: 'Created' });
    });

    it('a data de hoje é a do relógio local: passa às 22h30 de São Paulo, quando em UTC já é amanhã', async () => {
      await preencher({ data_documento: '2026-11-03' });
      await enviar();

      expect(erros()).toEqual([]);
      pedido().flush({}, { status: 201, statusText: 'Created' });
    });

    it('a data de amanhã é recusada', async () => {
      await preencher({ data_documento: '2026-11-04' });
      await enviar();

      expect(erros()).toEqual(['Informe a data do documento, que não pode ser futura.']);
      controle.expectNone(URL_DA_IMPORTACAO);
    });

    it('o seletor de data não oferece dia futuro', () => {
      expect(tela().querySelector<HTMLInputElement>('#data_documento')?.max).toBe('2026-11-03');
    });
  });

  describe('falha ao enviar', () => {
    it.each([
      [422, 'O servidor recusou os dados'],
      [404, 'Paciente não encontrado'],
      [403, 'Esta conta não pode importar laudos'],
      [500, 'Não foi possível importar o laudo agora']
    ])('o %i avisa na tela, mantém os dados e fica na tela', async (status, mensagem) => {
      await preencher();
      await enviar();
      await responderComErro(status);

      expect(aviso()).toContain(mensagem);
      expect(tela().querySelector<HTMLInputElement>('#titulo')?.value).toBe('Avaliação cardiológica');
      expect(tela().querySelector('.arquivo-escolhido')?.textContent).toContain('eco-2019.pdf');
      expect(router.navigate).not.toHaveBeenCalled();
      expect(tela().querySelector<HTMLButtonElement>('.form-actions button[type="submit"]')?.disabled).toBe(false);
    });

    it.each([
      [400, 'O arquivo não é um PDF válido.'],
      [413, 'O PDF passa do limite de 10 MB e não foi gravado.']
    ])('o %i do servidor aparece junto do campo do arquivo, com o motivo', async (status, detalhe) => {
      await preencher();
      await enviar();
      pedido().flush({ detail: detalhe }, { status, statusText: 'Erro' });
      await fixture.whenStable();

      expect(erros()).toEqual([detalhe]);
      expect(aviso()).toBeUndefined();
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('sem conexão, avisa e deixa enviar de novo', async () => {
      await preencher();
      await enviar();
      pedido().error(new ProgressEvent('error'));
      await fixture.whenStable();

      expect(aviso()).toContain('Não foi possível conectar ao servidor');

      await enviar();
      expect(aviso()).toBeUndefined();
      pedido().flush({}, { status: 201, statusText: 'Created' });
      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
    });
  });

  describe('sessão expirada ao enviar', () => {
    it('mostra o login na tela, mantém o PDF e os dados e bloqueia o envio', async () => {
      await sessaoExpiradaAoEnviar();

      expect(tela().querySelector('app-session-expired')).not.toBeNull();
      expect(tela().querySelector('.arquivo-escolhido')?.textContent).toContain('eco-2019.pdf');
      expect(tela().querySelector<HTMLButtonElement>('.form-actions button[type="submit"]')?.disabled).toBe(true);
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('com a mesma conta, reenvia sozinho num único POST', async () => {
      await sessaoExpiradaAoEnviar();
      await entrarDeNovo(MEDICA);

      const requisicao = pedido();
      expect((corpo(requisicao).get('file') as File).name).toBe('eco-2019.pdf');
      requisicao.flush({}, { status: 201, statusText: 'Created' });
      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
    });

    it('com outra conta, não envia sozinho: pede para conferir e só o clique envia', async () => {
      await sessaoExpiradaAoEnviar();
      await entrarDeNovo(OUTRO_MEDICO);

      controle.expectNone(URL_DA_IMPORTACAO);
      expect(aviso()).toContain('Você entrou com outra conta');
      expect(tela().querySelector('.arquivo-escolhido')?.textContent).toContain('eco-2019.pdf');

      await enviar();
      pedido().flush({}, { status: 201, statusText: 'Created' });
      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
    });
  });
});
