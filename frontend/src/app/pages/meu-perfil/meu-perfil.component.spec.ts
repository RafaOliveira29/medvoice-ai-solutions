import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideEnvironmentNgxMask } from 'ngx-mask';
import { MeuPerfilComponent } from './meu-perfil.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { AuthService } from '../../services/auth.service';
import { Perfil } from '../../models/perfil.model';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const MEDICO: Perfil = { id: 4, name: 'Dra. Helena Martins', email: 'helena@exemplo.test', phone: '19988887777', role: 'medico', specialty: 'cardiologia', specialty_nome: 'Cardiologia Clínica', crm: '123456-SP' };
const RECEPCAO: Perfil = { id: 3, name: 'Carla Souza', email: 'carla@exemplo.test', phone: null, role: 'recepcionista', specialty: null, specialty_nome: null, crm: null };

function sessaoDe(perfil: Perfil): UsuarioSessao {
  return { id: perfil.id, name: perfil.name, email: perfil.email, role: perfil.role, specialty: perfil.specialty, patient_id: null };
}

describe('MeuPerfilComponent', () => {
  let harness: RouterTestingHarness;
  let controle: HttpTestingController;

  async function abrir(perfil: Perfil): Promise<void> {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: sessaoDe(perfil) }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'perfil', component: MeuPerfilComponent }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideEnvironmentNgxMask()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/perfil');
    controle.expectOne(req => req.method === 'GET' && req.url === `${API}/perfil`).flush(perfil);
    await harness.fixture.whenStable();
  }

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function tela(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function campo(id: string): HTMLInputElement | null {
    return tela().querySelector<HTMLInputElement>(`#${id}`);
  }

  async function preencher(id: string, valor: string): Promise<void> {
    const el = campo(id)!;
    el.value = valor;
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('blur'));
    await harness.fixture.whenStable();
  }

  function botaoSalvar(): HTMLButtonElement {
    return tela().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  }

  async function enviar(): Promise<void> {
    botaoSalvar().click();
    await harness.fixture.whenStable();
  }

  function pedidoDeGravacao(): TestRequest {
    return controle.expectOne(req => req.method === 'PUT' && req.url === `${API}/perfil`);
  }

  async function responder(pedido: TestRequest, corpo: object, status: number, headers: Record<string, string> = {}): Promise<void> {
    if (status === 0) {
      pedido.error(new ProgressEvent('error'));
    } else {
      pedido.flush(corpo, { status, statusText: 'Erro', headers });
    }
    await harness.fixture.whenStable();
  }

  function textoDoErro(id: string): string {
    return tela().querySelector(`#${id}`)?.textContent?.trim() ?? '';
  }

  describe('ao abrir', () => {
    it('preenche nome, e-mail e telefone com o que o servidor devolveu', async () => {
      await abrir(MEDICO);

      expect(campo('perfil-nome')!.value).toBe(MEDICO.name);
      expect(campo('perfil-email')!.value).toBe(MEDICO.email);
      expect(campo('perfil-telefone')!.value).toBe('(19) 98888-7777');
    });

    it('o médico vê CRM e especialidade só para leitura, com a nota do administrador', async () => {
      await abrir(MEDICO);
      const registro = tela().querySelector('.perfil__registro')!;

      expect(registro.textContent).toContain('123456-SP');
      expect(registro.textContent).toContain('Cardiologia Clínica');
      expect(registro.textContent).toContain('CRM e especialidade são alterados pelo administrador.');
      expect(registro.querySelector('input, select')).toBeNull();
    });

    it('a recepção não vê CRM nem especialidade', async () => {
      await abrir(RECEPCAO);

      expect(tela().querySelector('.perfil__registro')).toBeNull();
      expect(tela().textContent).not.toContain('CRM');
      expect(tela().textContent).not.toContain('Especialidade');
    });

    it('falha ao carregar mostra o erro e tenta de novo', async () => {
      sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: sessaoDe(RECEPCAO) }));
      TestBed.configureTestingModule({
        providers: [
          provideRouter([{ path: 'perfil', component: MeuPerfilComponent }]),
          provideHttpClient(withInterceptors([authInterceptor])),
          provideHttpClientTesting(),
          provideEnvironmentNgxMask()
        ]
      });
      controle = TestBed.inject(HttpTestingController);
      harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/perfil');
      controle.expectOne(`${API}/perfil`).flush({ detail: 'erro' }, { status: 500, statusText: 'Erro' });
      await harness.fixture.whenStable();

      expect(tela().textContent).toContain('Não foi possível carregar o seu perfil.');
      tela().querySelector<HTMLButtonElement>('.mv-estado button')!.click();
      controle.expectOne(`${API}/perfil`).flush(RECEPCAO);
      await harness.fixture.whenStable();

      expect(campo('perfil-nome')!.value).toBe(RECEPCAO.name);
    });
  });

  describe('senha atual para trocar o e-mail', () => {
    it('fica escondida com o mesmo e-mail, inclusive em outra caixa e com espaços', async () => {
      await abrir(RECEPCAO);

      expect(campo('perfil-senha-atual')).toBeNull();
      await preencher('perfil-email', '  CARLA@Exemplo.TEST ');

      expect(campo('perfil-senha-atual')).toBeNull();
    });

    it('aparece quando o e-mail digitado é outro e some ao voltar ao atual, limpando o que foi digitado', async () => {
      await abrir(RECEPCAO);
      const senha = crypto.randomUUID();

      await preencher('perfil-email', 'carla.souza@exemplo.test');
      expect(campo('perfil-senha-atual')).not.toBeNull();
      await preencher('perfil-senha-atual', senha);

      await preencher('perfil-email', RECEPCAO.email);
      expect(campo('perfil-senha-atual')).toBeNull();

      await preencher('perfil-email', 'carla.souza@exemplo.test');
      expect(campo('perfil-senha-atual')!.value).toBe('');
    });

    it('sem trocar o e-mail, o corpo vai sem senha_atual', async () => {
      await abrir(RECEPCAO);
      await preencher('perfil-nome', 'Carla Souza Lima');
      await enviar();

      const pedido = pedidoDeGravacao();
      expect(pedido.request.body).toEqual({ name: 'Carla Souza Lima', email: RECEPCAO.email, phone: null });
      expect('senha_atual' in pedido.request.body).toBe(false);
      pedido.flush({ ...RECEPCAO, name: 'Carla Souza Lima' });
      controle.expectOne(`${API}/auth/me`).flush(sessaoDe(RECEPCAO));
    });

    it('com o mesmo e-mail em outra caixa, o corpo também vai sem senha_atual', async () => {
      await abrir(RECEPCAO);
      await preencher('perfil-email', 'Carla@Exemplo.test');
      await enviar();

      const pedido = pedidoDeGravacao();
      expect('senha_atual' in pedido.request.body).toBe(false);
      pedido.flush(RECEPCAO);
      controle.expectOne(`${API}/auth/me`).flush(sessaoDe(RECEPCAO));
    });

    it('trocando o e-mail, a senha atual vai no corpo', async () => {
      await abrir(MEDICO);
      const senha = crypto.randomUUID();
      await preencher('perfil-email', 'helena.martins@exemplo.test');
      await preencher('perfil-senha-atual', senha);
      await enviar();

      const pedido = pedidoDeGravacao();
      const corpo = pedido.request.body as Record<string, unknown>;
      const foiASenhaDigitada = corpo['senha_atual'] === senha;
      expect(corpo['email']).toBe('helena.martins@exemplo.test');
      expect(foiASenhaDigitada).toBe(true);
      pedido.flush({ ...MEDICO, email: 'helena.martins@exemplo.test' });
      controle.expectOne(`${API}/auth/me`).flush(sessaoDe(MEDICO));
    });

    it('trocando o e-mail sem a senha atual, nada é enviado e o campo pede a senha', async () => {
      await abrir(MEDICO);
      await preencher('perfil-email', 'helena.martins@exemplo.test');
      await enviar();

      controle.expectNone(req => req.method === 'PUT');
      expect(textoDoErro('perfil-senha-atual-dica')).toContain('Informe a sua senha atual');
    });

    it('a senha atual curta demais também não sai', async () => {
      await abrir(MEDICO);
      await preencher('perfil-email', 'helena.martins@exemplo.test');
      await preencher('perfil-senha-atual', 'curta');
      await enviar();

      controle.expectNone(req => req.method === 'PUT');
    });
  });

  describe('validação local', () => {
    it.each([
      ['perfil-nome', 'A', 'perfil-nome-erro'],
      ['perfil-email', 'sem-arroba', 'perfil-email-erro']
    ])('%s inválido não envia e mostra o erro junto do campo', async (id, valor, idDoErro) => {
      await abrir(RECEPCAO);
      await preencher(id, valor);
      await enviar();

      controle.expectNone(req => req.method === 'PUT');
      expect(textoDoErro(idDoErro)).not.toBe('');
    });

    it('telefone apagado vai como null', async () => {
      await abrir(MEDICO);
      await preencher('perfil-telefone', '');
      await enviar();

      const pedido = pedidoDeGravacao();
      expect(pedido.request.body.phone).toBeNull();
      pedido.flush({ ...MEDICO, phone: null });
      controle.expectOne(`${API}/auth/me`).flush(sessaoDe(MEDICO));
    });
  });

  describe('envio', () => {
    it('trava o botão em "Salvando..." e não envia duas vezes', async () => {
      await abrir(RECEPCAO);
      await enviar();

      expect(botaoSalvar().disabled).toBe(true);
      expect(botaoSalvar().textContent).toContain('Salvando...');
      tela().querySelector('form')!.dispatchEvent(new Event('submit'));
      await harness.fixture.whenStable();

      const pedido = pedidoDeGravacao();
      pedido.flush(RECEPCAO);
      controle.expectOne(`${API}/auth/me`).flush(sessaoDe(RECEPCAO));
      await harness.fixture.whenStable();
      expect(botaoSalvar().disabled).toBe(false);
    });

    it('sucesso mostra o aviso, preenche com o gravado e atualiza o nome da sessão', async () => {
      await abrir(RECEPCAO);
      const auth = TestBed.inject(AuthService);
      await preencher('perfil-nome', 'Carla Souza Lima');
      await enviar();

      await responder(pedidoDeGravacao(), { ...RECEPCAO, name: 'Carla Souza Lima', phone: '19977776666' }, 200);
      controle.expectOne(req => req.method === 'GET' && req.url === `${API}/auth/me`).flush({ ...sessaoDe(RECEPCAO), name: 'Carla Souza Lima' });
      await harness.fixture.whenStable();

      expect(tela().querySelector('.mv-aviso--sucesso')?.textContent).toContain('Seus dados foram atualizados.');
      expect(campo('perfil-telefone')!.value).toBe('(19) 97777-6666');
      expect(auth.usuario()?.name).toBe('Carla Souza Lima');
    });

    it('depois de trocar o e-mail com sucesso, a senha atual some e o e-mail novo vira o atual', async () => {
      await abrir(MEDICO);
      await preencher('perfil-email', 'helena.martins@exemplo.test');
      await preencher('perfil-senha-atual', crypto.randomUUID());
      await enviar();

      await responder(pedidoDeGravacao(), { ...MEDICO, email: 'helena.martins@exemplo.test' }, 200);
      controle.expectOne(`${API}/auth/me`).flush(sessaoDe(MEDICO));
      await harness.fixture.whenStable();

      expect(campo('perfil-senha-atual')).toBeNull();
      expect(campo('perfil-email')!.value).toBe('helena.martins@exemplo.test');
    });
  });

  describe('erros do servidor', () => {
    async function trocarEmailEEnviar(): Promise<TestRequest> {
      await preencher('perfil-email', 'helena.martins@exemplo.test');
      await preencher('perfil-senha-atual', crypto.randomUUID());
      await enviar();
      return pedidoDeGravacao();
    }

    it('409 da senha atual aparece no campo Senha atual, não no e-mail', async () => {
      await abrir(MEDICO);
      await responder(await trocarEmailEEnviar(), { detail: 'A senha atual não confere.' }, 409);

      expect(textoDoErro('perfil-senha-atual-dica')).toBe('A senha atual não confere.');
      expect(textoDoErro('perfil-email-erro')).toBe('');
      expect(tela().querySelector('.mv-aviso--perigo')).toBeNull();
      expect(campo('perfil-senha-atual')!.classList).toContain('is-invalid');
    });

    it('409 do e-mail em uso aparece no campo E-mail', async () => {
      await abrir(MEDICO);
      await responder(await trocarEmailEEnviar(), { detail: 'Este e-mail já pertence a outra conta.' }, 409);

      expect(textoDoErro('perfil-email-erro')).toBe('Este e-mail já pertence a outra conta.');
      expect(campo('perfil-email')!.classList).toContain('is-invalid');
      expect(campo('perfil-senha-atual')!.classList).not.toContain('is-invalid');
    });

    it('digitar no campo apaga o erro do servidor', async () => {
      await abrir(MEDICO);
      await responder(await trocarEmailEEnviar(), { detail: 'Este e-mail já pertence a outra conta.' }, 409);
      await preencher('perfil-email', 'helena.m@exemplo.test');

      expect(textoDoErro('perfil-email-erro')).toBe('');
    });

    it('400 sem senha mostra o campo Senha atual com a mensagem e passa a mandar a senha', async () => {
      await abrir(MEDICO);
      await preencher('perfil-nome', 'Dra. Helena M.');
      await enviar();
      await responder(pedidoDeGravacao(), { detail: 'Para trocar o e-mail, informe a senha atual.' }, 400);

      expect(textoDoErro('perfil-senha-atual-dica')).toBe('Para trocar o e-mail, informe a senha atual.');
      const senha = crypto.randomUUID();
      await preencher('perfil-senha-atual', senha);
      await enviar();

      const pedido = pedidoDeGravacao();
      const foiASenhaDigitada = pedido.request.body.senha_atual === senha;
      expect(foiASenhaDigitada).toBe(true);
      pedido.flush(MEDICO);
      controle.expectOne(`${API}/auth/me`).flush(sessaoDe(MEDICO));
    });

    it.each([
      [422, { detail: [{ loc: ['body', 'phone'], msg: 'x', type: 'x' }] }, {}, 'O servidor não aceitou o telefone. Confira e tente de novo.'],
      [422, { detail: [{ loc: ['body', 'name'], msg: 'x', type: 'x' }, { loc: ['body', 'email'], msg: 'y', type: 'y' }] }, {}, 'O servidor não aceitou o nome, o e-mail. Confira e tente de novo.'],
      [422, { detail: 'formato inesperado' }, {}, 'Algum dado não foi aceito pelo servidor. Confira os campos e tente de novo.'],
      [429, { detail: 'bloqueada' }, { 'Retry-After': '600' }, 'Conta temporariamente bloqueada. Tente novamente em 10 min.'],
      [0, {}, {}, 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.'],
      [500, { detail: 'erro' }, {}, 'Não foi possível salvar agora. Tente novamente.']
    ])('%s mostra a mensagem geral', async (status, corpo, headers, esperado) => {
      await abrir(RECEPCAO);
      await enviar();
      await responder(pedidoDeGravacao(), corpo, status, headers);

      expect(tela().querySelector('.mv-aviso--perigo')?.textContent?.trim()).toBe(esperado);
      expect(botaoSalvar().disabled).toBe(false);
    });
  });

  describe('trocar senha', () => {
    function botaoTrocar(): HTMLButtonElement {
      return tela().querySelector<HTMLButtonElement>('.perfil__cartao--senha button[type="submit"]')!;
    }

    async function trocar(): Promise<void> {
      botaoTrocar().click();
      await harness.fixture.whenStable();
    }

    async function preencherTroca(atual: string, nova: string, confirmacao = nova): Promise<void> {
      await preencher('troca-atual', atual);
      await preencher('troca-nova', nova);
      await preencher('troca-confirmacao', confirmacao);
    }

    function pedidoDeTroca(): TestRequest {
      return controle.expectOne(req => req.method === 'POST' && req.url === `${API}/auth/senha`);
    }

    function avisoDaTroca(seletor: string): string {
      return tela().querySelector(`.perfil__cartao--senha ${seletor}`)?.textContent?.trim() ?? '';
    }

    it('os campos de senha nova pedem ao navegador uma senha nova, não a salva', async () => {
      await abrir(RECEPCAO);

      expect(campo('troca-atual')!.getAttribute('autocomplete')).toBe('current-password');
      expect(campo('troca-nova')!.getAttribute('autocomplete')).toBe('new-password');
      expect(campo('troca-confirmacao')!.getAttribute('autocomplete')).toBe('new-password');
    });

    it('manda a senha atual e a nova, guarda o token novo, limpa os campos e avisa', async () => {
      await abrir(MEDICO);
      const auth = TestBed.inject(AuthService);
      const atual = crypto.randomUUID();
      const nova = crypto.randomUUID();
      const tokenNovo = crypto.randomUUID();
      await preencherTroca(atual, nova);
      await trocar();

      const pedido = pedidoDeTroca();
      const corpo = pedido.request.body as Record<string, unknown>;
      const corpoCerto = corpo['senha_atual'] === atual && corpo['nova_senha'] === nova;
      expect(corpoCerto).toBe(true);
      pedido.flush({ access_token: tokenNovo, token_type: 'bearer', usuario: sessaoDe(MEDICO) });
      await harness.fixture.whenStable();

      const sessaoNova = auth.token() === tokenNovo;
      expect(sessaoNova).toBe(true);
      expect(avisoDaTroca('.mv-aviso--sucesso')).toBe('Senha alterada. As outras sessões desta conta foram encerradas.');
      expect([campo('troca-atual')!.value, campo('troca-nova')!.value, campo('troca-confirmacao')!.value]).toEqual(['', '', '']);
      expect(tela().querySelector('.perfil__cartao--senha .perfil__erro-campo')).toBeNull();
    });

    it.each([
      ['nova curta', 'curta12', 'curta12'],
      ['nova acima de 72 bytes', 'é'.repeat(37), 'é'.repeat(37)],
      ['confirmação diferente', 'nova-senha-1', 'nova-senha-2']
    ])('%s não envia', async (_caso, nova, confirmacao) => {
      await abrir(RECEPCAO);
      await preencherTroca(crypto.randomUUID(), nova, confirmacao);
      await trocar();

      controle.expectNone(req => req.url === `${API}/auth/senha`);
      expect(tela().querySelector('.perfil__cartao--senha .perfil__erro-campo')).not.toBeNull();
    });

    it('a confirmação diferente aparece junto do campo', async () => {
      await abrir(RECEPCAO);
      await preencherTroca(crypto.randomUUID(), 'nova-senha-1', 'nova-senha-2');

      expect(textoDoErro('troca-confirmacao-erro')).toBe('As senhas não conferem.');
    });

    it('409 aparece no campo Senha atual e a sessão não muda', async () => {
      await abrir(MEDICO);
      const auth = TestBed.inject(AuthService);
      const tokenAntes = auth.token();
      await preencherTroca(crypto.randomUUID(), crypto.randomUUID());
      await trocar();
      await responder(pedidoDeTroca(), { detail: 'A senha atual não confere.' }, 409);

      const sessaoMantida = auth.token() === tokenAntes;
      expect(sessaoMantida).toBe(true);
      expect(textoDoErro('troca-atual-erro')).toBe('A senha atual não confere.');
      expect(campo('troca-atual')!.classList).toContain('is-invalid');
      expect(avisoDaTroca('.mv-aviso--perigo')).toBe('');
    });

    it.each([
      [422, { detail: [{ loc: ['body', 'nova_senha'], msg: 'x', type: 'x' }] }, {}, 'O servidor não aceitou a nova senha. Confira e tente de novo.'],
      [429, { detail: 'bloqueada' }, { 'Retry-After': '120' }, 'Conta temporariamente bloqueada. Tente novamente em 2 min.'],
      [0, {}, {}, 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.'],
      [500, { detail: 'erro' }, {}, 'Não foi possível trocar a senha agora. Tente novamente.']
    ])('%s mostra a mensagem no cartão da senha', async (status, corpo, headers, esperado) => {
      await abrir(RECEPCAO);
      await preencherTroca(crypto.randomUUID(), crypto.randomUUID());
      await trocar();
      await responder(pedidoDeTroca(), corpo, status, headers);

      expect(avisoDaTroca('.mv-aviso--perigo')).toBe(esperado);
      expect(botaoTrocar().disabled).toBe(false);
    });

    it('trava o botão em "Trocando..." e não envia duas vezes', async () => {
      await abrir(RECEPCAO);
      await preencherTroca(crypto.randomUUID(), crypto.randomUUID());
      await trocar();

      expect(botaoTrocar().disabled).toBe(true);
      expect(botaoTrocar().textContent).toContain('Trocando...');
      tela().querySelector('.perfil__cartao--senha form')!.dispatchEvent(new Event('submit'));
      await harness.fixture.whenStable();

      pedidoDeTroca().flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario: sessaoDe(RECEPCAO) });
    });

    it('os cartões são independentes: salvar os dados não valida a senha, e trocar a senha não mexe nos dados', async () => {
      await abrir(RECEPCAO);
      await preencher('perfil-nome', 'Carla Souza Lima');
      await preencher('troca-atual', 'x');
      await enviar();

      const gravacao = pedidoDeGravacao();
      expect(gravacao.request.body.name).toBe('Carla Souza Lima');
      gravacao.flush({ ...RECEPCAO, name: 'Carla Souza Lima' });
      controle.expectOne(`${API}/auth/me`).flush(sessaoDe(RECEPCAO));
      await harness.fixture.whenStable();
      expect(campo('troca-atual')!.value).toBe('x');

      await preencher('perfil-nome', 'A');
      await preencherTroca(crypto.randomUUID(), crypto.randomUUID());
      await trocar();
      pedidoDeTroca().flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario: sessaoDe(RECEPCAO) });
      await harness.fixture.whenStable();

      expect(campo('perfil-nome')!.value).toBe('A');
      controle.expectNone(req => req.method === 'PUT');
    });
  });
});
