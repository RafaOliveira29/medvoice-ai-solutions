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
const LAUDO = 'Paciente com dor torácica.\n\nConduta: repouso e retorno em 30 dias.';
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

  async function preencher(campos: Partial<Record<'titulo' | 'clinica_origem' | 'medico_externo' | 'data_documento' | 'laudo', string>> = {}): Promise<void> {
    const valores = { titulo: 'Avaliação cardiológica', clinica_origem: 'Clínica São Lucas', medico_externo: '', data_documento: '2019-05-20', laudo: LAUDO, ...campos };
    for (const [campo, valor] of Object.entries(valores)) {
      await digitar(campo, valor);
    }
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
    it('manda o POST no contrato, com os campos sem espaço nas bordas e a quebra de linha do laudo preservada', async () => {
      await preencher({ titulo: '  Avaliação  ', clinica_origem: ' Clínica São Lucas ', medico_externo: ' Dr. Souza ', laudo: `\n${LAUDO}\n` });
      await enviar();

      const requisicao = pedido();
      expect(requisicao.request.method).toBe('POST');
      expect(requisicao.request.body).toEqual({
        titulo: 'Avaliação',
        clinica_origem: 'Clínica São Lucas',
        medico_externo: 'Dr. Souza',
        data_documento: '2019-05-20',
        laudo: LAUDO
      });
      requisicao.flush({ id: 11, paciente_id: 3, medico_id: 7, data: '2019-05-20T15:00:00Z', status: 'finalizada', origem: 'importado' }, { status: 201, statusText: 'Created' });
    });

    it('sem médico externo, o campo nem vai no corpo', async () => {
      await preencher({ medico_externo: '   ' });
      await enviar();

      const requisicao = pedido();
      expect(requisicao.request.body).not.toHaveProperty('medico_externo');
      requisicao.flush({}, { status: 201, statusText: 'Created' });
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
    it('sem preencher, mostra as mensagens dos obrigatórios e não envia', async () => {
      await enviar();

      expect(erros()).toEqual([
        'Informe o título, de 2 a 120 caracteres.',
        'Informe a clínica, de 2 a 120 caracteres.',
        'Informe a data do documento, que não pode ser futura.',
        'Cole o texto do laudo, com no mínimo 20 e no máximo 100.000 caracteres.'
      ]);
      controle.expectNone(URL_DA_IMPORTACAO);
    });

    it.each([
      ['titulo', 'A', 'Informe o título'],
      ['titulo', '   ', 'Informe o título'],
      ['titulo', 'x'.repeat(121), 'Informe o título'],
      ['clinica_origem', 'A', 'Informe a clínica'],
      ['clinica_origem', 'x'.repeat(121), 'Informe a clínica'],
      ['medico_externo', 'x'.repeat(121), 'máximo 120'],
      ['laudo', 'x'.repeat(19), 'Cole o texto do laudo'],
      ['laudo', `${' '.repeat(10)}${'x'.repeat(19)}${' '.repeat(10)}`, 'Cole o texto do laudo'],
      ['laudo', 'x'.repeat(100001), 'máximo 100.000']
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
      ['medico_externo', 'x'.repeat(120)],
      ['laudo', 'x'.repeat(20)],
      ['laudo', 'a b c d e f g h i j k'],
      ['laudo', 'x'.repeat(100000)],
      ['laudo', `${' '.repeat(10)}${'x'.repeat(100000)}${' '.repeat(10)}`]
    ])('%s no limite da regra passa', async (campo, valor) => {
      await preencher({ [campo]: valor });
      await enviar();

      expect(erros()).toEqual([]);
      pedido().flush({}, { status: 201, statusText: 'Created' });
    });

    it('o laudo acima do teto é recusado inteiro, sem cortar o texto colado', async () => {
      const acimaDoTeto = 'x'.repeat(100001);
      await preencher({ laudo: acimaDoTeto });
      await enviar();

      const campo = tela().querySelector<HTMLTextAreaElement>('#laudo')!;
      const semCorte = campo.value === acimaDoTeto;
      expect(semCorte).toBe(true);
      expect(campo.hasAttribute('maxlength')).toBe(false);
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
    ])('o %i avisa na tela, mantém o texto e fica na tela', async (status, mensagem) => {
      await preencher();
      await enviar();
      await responderComErro(status);

      expect(aviso()).toContain(mensagem);
      expect(tela().querySelector<HTMLTextAreaElement>('#laudo')?.value).toBe(LAUDO);
      expect(router.navigate).not.toHaveBeenCalled();
      expect(tela().querySelector<HTMLButtonElement>('.form-actions button[type="submit"]')?.disabled).toBe(false);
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
    it('mostra o login na tela, mantém o texto colado e bloqueia o envio', async () => {
      await sessaoExpiradaAoEnviar();

      expect(tela().querySelector('app-session-expired')).not.toBeNull();
      expect(tela().querySelector<HTMLTextAreaElement>('#laudo')?.value).toBe(LAUDO);
      expect(tela().querySelector<HTMLButtonElement>('.form-actions button[type="submit"]')?.disabled).toBe(true);
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('com a mesma conta, reenvia sozinho num único POST', async () => {
      await sessaoExpiradaAoEnviar();
      await entrarDeNovo(MEDICA);

      const requisicao = pedido();
      expect(requisicao.request.body).toMatchObject({ laudo: LAUDO });
      requisicao.flush({}, { status: 201, statusText: 'Created' });
      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
    });

    it('com outra conta, não envia sozinho: pede para conferir e só o clique envia', async () => {
      await sessaoExpiradaAoEnviar();
      await entrarDeNovo(OUTRO_MEDICO);

      controle.expectNone(URL_DA_IMPORTACAO);
      expect(aviso()).toContain('Você entrou com outra conta');
      expect(tela().querySelector<HTMLTextAreaElement>('#laudo')?.value).toBe(LAUDO);

      await enviar();
      pedido().flush({}, { status: 201, statusText: 'Created' });
      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
    });
  });
});
