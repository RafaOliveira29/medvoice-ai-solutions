import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AdminContaComponent } from './admin-conta.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { AdminUser } from '../../models/admin.model';
import { EspecialidadeCadastrada } from '../../models/specialty.model';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const LISTA_DE_ESPECIALIDADES = `${API}/admin/especialidades`;

function especialidade(code: string, name: string, is_active = true): EspecialidadeCadastrada {
  return { code, name, is_active, medicos_ativos: 0, medicos: 0 };
}

const ESPECIALIDADES = [
  especialidade('cardiologia', 'Cardiologia'),
  especialidade('clinica_geral', 'Clínica Geral'),
  especialidade('medicina_do_esporte', 'Medicina do Esporte'),
  especialidade('neurologia', 'Neurologia', false),
  especialidade('pediatria', 'Pediatria')
];

const ADMINISTRADOR: UsuarioSessao = { id: 9, name: 'Ana Gestora', email: 'gestora@medvoice.local', role: 'administrador', specialty: null, patient_id: null };

function conta(alteracoes: Partial<AdminUser> = {}): AdminUser {
  return {
    id: 6, name: 'Dra. Fernanda Castro', email: 'fernanda@exemplo.test', role: 'medico', specialty: 'pediatria', specialty_nome: 'Pediatria', crm: '345678-SP',
    duracao_consulta_min: 20, is_active: true, tem_senha: false, sem_horario: false, created_at: '2026-11-10T12:00:00Z', ...alteracoes
  };
}

describe('AdminContaComponent', () => {
  let harness: RouterTestingHarness;
  let controle: HttpTestingController;

  async function abrir(url: string): Promise<void> {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: ADMINISTRADOR }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'admin/usuarios/novo', component: AdminContaComponent },
          { path: 'admin/usuarios/:id/editar', component: AdminContaComponent }
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
  }

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  async function responderEspecialidades(lista: EspecialidadeCadastrada[] = ESPECIALIDADES): Promise<void> {
    controle.expectOne(req => req.method === 'GET' && req.url === LISTA_DE_ESPECIALIDADES).flush(lista);
    await harness.fixture.whenStable();
  }

  function opcoesDaEspecialidade(): string[] {
    return Array.from(tela().querySelectorAll<HTMLOptionElement>('#conta-especialidade option')).map(o => o.textContent?.trim() ?? '');
  }

  function erroDaEspecialidadeNaTela(): string | undefined {
    return tela().querySelector('#conta-especialidade-erro')?.textContent?.trim();
  }

  function tela(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function campo<T extends HTMLInputElement | HTMLSelectElement>(id: string): T {
    return tela().querySelector<T>(`#${id}`)!;
  }

  async function preencher(id: string, valor: string): Promise<void> {
    const el = campo(id);
    el.value = valor;
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input'));
    el.dispatchEvent(new Event('blur'));
    await harness.fixture.whenStable();
  }

  async function escolherPapel(valor: 'medico' | 'recepcionista'): Promise<void> {
    tela().querySelector<HTMLInputElement>(`input[type="radio"][value="${valor}"]`)!.click();
    await harness.fixture.whenStable();
  }

  async function enviar(): Promise<void> {
    tela().querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await harness.fixture.whenStable();
  }

  function pedidoDeCriacao(): TestRequest {
    return controle.expectOne(req => req.method === 'POST' && req.url === `${API}/admin/users`);
  }

  async function preencherMedico(crm = '123456-SP'): Promise<void> {
    await preencher('conta-nome', 'Dr. Rui Prado');
    await preencher('conta-email', 'rui@exemplo.test');
    await preencher('conta-especialidade', 'cardiologia');
    await preencher('conta-crm', crm);
  }

  describe('nova conta', () => {
    beforeEach(async () => {
      await abrir('/admin/usuarios/novo');
      await responderEspecialidades();
    });

    it('o select vem do servidor: só as ativas, inclusive a criada pelo administrador, na ordem da lista', () => {
      expect(opcoesDaEspecialidade()).toEqual(['Selecione...', 'Cardiologia', 'Clínica Geral', 'Medicina do Esporte', 'Pediatria']);
    });

    it('a especialidade nova vai pelo código', async () => {
      await preencherMedico();
      await preencher('conta-especialidade', 'medicina_do_esporte');
      await enviar();
      const pedido = pedidoDeCriacao();

      expect(pedido.request.body.specialty).toBe('medicina_do_esporte');
      pedido.flush({ detail: 'erro' }, { status: 500, statusText: 'erro' });
    });

    it.each([
      [400, 'Especialidade não cadastrada.'],
      [409, 'A especialidade Pediatria está inativa. Ative a especialidade Pediatria antes.']
    ])('%i da especialidade aparece no campo, sem o alerta geral, e a lista é pedida de novo sem a escolhida', async (status, detalhe) => {
      await preencherMedico();
      await preencher('conta-especialidade', 'pediatria');
      await enviar();
      pedidoDeCriacao().flush({ detail: detalhe }, { status, statusText: 'erro' });
      await harness.fixture.whenStable();

      expect(erroDaEspecialidadeNaTela()).toBe(detalhe);
      expect(campo<HTMLSelectElement>('conta-especialidade').getAttribute('aria-invalid')).toBe('true');
      expect(tela().querySelector('.conta__erro[role="alert"]')).toBeNull();

      await responderEspecialidades(ESPECIALIDADES.map(item => (item.code === 'pediatria' ? { ...item, is_active: false } : item)));

      expect(opcoesDaEspecialidade()).not.toContain('Pediatria');
      expect(campo<HTMLSelectElement>('conta-especialidade').value).toBe('');
      expect(erroDaEspecialidadeNaTela()).toBe(detalhe);
      await enviar();
      controle.expectNone(req => req.method === 'POST');

      await preencher('conta-especialidade', 'cardiologia');

      expect(erroDaEspecialidadeNaTela()).toBeUndefined();
    });

    it('outro 409 continua no alerta geral', async () => {
      await preencherMedico();
      await enviar();
      pedidoDeCriacao().flush({ detail: 'A especialidade é obrigatória para o médico.' }, { status: 409, statusText: 'erro' });
      await harness.fixture.whenStable();

      expect(tela().querySelector('.conta__erro[role="alert"]')?.textContent?.trim()).toBe('A especialidade é obrigatória para o médico.');
      controle.expectNone(LISTA_DE_ESPECIALIDADES);
    });

    it('começa como médico, com especialidade, CRM e duração padrão de 30 minutos', () => {
      expect(tela().querySelector('h1')?.textContent).toBe('Nova conta');
      expect(tela().querySelector<HTMLInputElement>('input[value="medico"]')?.checked).toBe(true);
      expect(campo<HTMLInputElement>('conta-duracao').value).toBe('30');
      expect(campo('conta-crm')).toBeTruthy();
      expect(tela().querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Criar conta');
    });

    it('vazia não envia e aponta os campos obrigatórios', async () => {
      await enviar();

      controle.expectNone(`${API}/admin/users`);
      expect(tela().querySelector('#conta-nome-erro')?.textContent).toContain('Informe o nome');
      expect(tela().querySelector('#conta-email-erro')?.textContent).toContain('e-mail válido');
      expect(tela().querySelector('#conta-especialidade-erro')?.textContent).toContain('Escolha a especialidade');
      expect(campo('conta-crm').getAttribute('aria-invalid')).toBe('true');
    });

    it.each(['12-SP', '123456SP', '12345678-SP', '123456-S', 'abc-SP'])('CRM "%s" fora do formato não envia', async crm => {
      await preencherMedico(crm);
      await enviar();

      controle.expectNone(`${API}/admin/users`);
      expect(tela().querySelector('#conta-crm-dica')?.classList).toContain('conta__erro-campo');
    });

    it.each(['9', '241', '30.5'])('duração %s fora de 10 a 240 minutos inteiros não envia', async duracao => {
      await preencherMedico();
      await preencher('conta-duracao', duracao);
      await enviar();

      controle.expectNone(`${API}/admin/users`);
    });

    it('médico vai com especialidade, CRM sem os espaços das pontas e a duração em número', async () => {
      await preencherMedico(' 1234-sp ');
      await preencher('conta-duracao', '45');
      await enviar();
      const pedido = pedidoDeCriacao();

      expect(pedido.request.body).toEqual({ name: 'Dr. Rui Prado', email: 'rui@exemplo.test', role: 'medico', specialty: 'cardiologia', crm: '1234-sp', duracao_consulta_min: 45 });
      pedido.flush(conta({ id: 20 }), { status: 201, statusText: 'Created' });
    });

    it('recepção esconde os dados de atendimento e vai sem CRM, especialidade nem duração', async () => {
      await escolherPapel('recepcionista');

      expect(tela().querySelector('#conta-crm')).toBeNull();
      expect(tela().querySelector('.conta__secao--medico')).toBeNull();
      await preencher('conta-nome', 'Bruno Teixeira');
      await preencher('conta-email', 'bruno@exemplo.test');
      await enviar();
      const pedido = pedidoDeCriacao();

      expect(pedido.request.body).toEqual({ name: 'Bruno Teixeira', email: 'bruno@exemplo.test', role: 'recepcionista' });
      pedido.flush(conta({ id: 21, role: 'recepcionista', specialty: null, specialty_nome: null, crm: null }), { status: 201, statusText: 'Created' });
    });

    it('criada, abre a edição da conta nova com o aviso de conta criada', async () => {
      await preencherMedico();
      await enviar();
      pedidoDeCriacao().flush(conta({ id: 20 }), { status: 201, statusText: 'Created' });
      await harness.fixture.whenStable();

      expect(TestBed.inject(Router).url).toBe('/admin/usuarios/20/editar?criada=1');
      controle.expectOne(`${API}/admin/users/20`).flush(conta({ id: 20 }));
      await harness.fixture.whenStable();
      await responderEspecialidades();
      await harness.fixture.whenStable();
      expect(tela().querySelector('.conta__criada')?.textContent).toContain('Conta criada sem senha');
    });

    it.each([
      [409, { detail: 'Este e-mail já pertence a outra conta.' }, 'Este e-mail já pertence a outra conta.'],
      [409, { detail: 'Este CRM já pertence a outra conta.' }, 'Este CRM já pertence a outra conta.'],
      [400, { detail: 'A conta de médico precisa de CRM e especialidade.' }, 'A conta de médico precisa de CRM e especialidade.'],
      [422, { detail: [{ loc: ['body', 'crm'], msg: 'String should match pattern', type: 'string_pattern_mismatch' }] }, 'O servidor não aceitou o CRM (formato 123456-SP). Confira e tente de novo.'],
      [422, { detail: [{ loc: ['body', 'email'], msg: 'x', type: 'x' }, { loc: ['body', 'duracao_consulta_min'], msg: 'y', type: 'y' }] }, 'O servidor não aceitou o e-mail, a duração da consulta (10 a 240 minutos). Confira e tente de novo.'],
      [422, { detail: 'formato inesperado' }, 'Algum dado não foi aceito pelo servidor. Confira os campos e tente de novo.'],
      [500, { detail: 'erro' }, 'Não foi possível salvar a conta agora. Tente novamente.']
    ])('%i mostra a mensagem certa e deixa salvar de novo', async (status, corpo, mensagem) => {
      await preencherMedico();
      await enviar();
      pedidoDeCriacao().flush(corpo, { status, statusText: 'erro' });
      await harness.fixture.whenStable();

      expect(tela().querySelector('.conta__erro[role="alert"]')?.textContent?.trim()).toBe(mensagem);
      expect(tela().querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
      expect(TestBed.inject(Router).url).toBe('/admin/usuarios/novo');
    });

    it('enquanto salva, o botão fica desabilitado e um segundo envio não sai', async () => {
      await preencherMedico();
      await enviar();

      expect(tela().querySelector<HTMLButtonElement>('button[type="submit"]')?.textContent?.trim()).toBe('Salvando...');
      await enviar();
      pedidoDeCriacao().flush(conta({ id: 20 }), { status: 201, statusText: 'Created' });
      await harness.fixture.whenStable();
      controle.expectOne(`${API}/admin/users/20`).flush(conta({ id: 20 }));
      await harness.fixture.whenStable();
      await responderEspecialidades();
    });
  });

  describe('edição', () => {
    async function abrirEdicao(atual: AdminUser, url = `/admin/usuarios/${atual.id}/editar`): Promise<void> {
      await abrir(url);
      controle.expectOne(`${API}/admin/users/${atual.id}`).flush(atual);
      await harness.fixture.whenStable();
      if (atual.role === 'medico') await responderEspecialidades();
    }

    function pedidoDeEdicao(id = 6): TestRequest {
      return controle.expectOne(req => req.method === 'PUT' && req.url === `${API}/admin/users/${id}`);
    }

    it('preenche com a conta e mostra o papel fixo, sem escolha', async () => {
      await abrirEdicao(conta());

      expect(tela().querySelector('h1')?.textContent).toBe('Editar conta');
      expect(campo<HTMLInputElement>('conta-nome').value).toBe('Dra. Fernanda Castro');
      expect(campo<HTMLSelectElement>('conta-especialidade').value).toBe('pediatria');
      expect(campo<HTMLInputElement>('conta-crm').value).toBe('345678-SP');
      expect(campo<HTMLInputElement>('conta-duracao').value).toBe('20');
      expect(tela().querySelector('.conta__papel-fixo')?.textContent).toBe('Médico(a)');
      expect(tela().querySelector('input[type="radio"]')).toBeNull();
    });

    it('salvar o médico manda nome, e-mail e os dados de atendimento, sem o papel, e avisa', async () => {
      await abrirEdicao(conta());
      await preencher('conta-duracao', '40');
      await enviar();
      const pedido = pedidoDeEdicao();

      expect(pedido.request.body).toEqual({ name: 'Dra. Fernanda Castro', email: 'fernanda@exemplo.test', specialty: 'pediatria', crm: '345678-SP', duracao_consulta_min: 40 });
      pedido.flush(conta({ duracao_consulta_min: 40 }));
      await harness.fixture.whenStable();
      expect(tela().querySelector('.conta__salvo[role="status"]')?.textContent?.trim()).toBe('Alterações salvas.');
    });

    it('a conta de recepção só tem nome e e-mail', async () => {
      await abrirEdicao(conta({ id: 5, name: 'Bruno Teixeira', email: 'bruno@exemplo.test', role: 'recepcionista', specialty: null, specialty_nome: null, crm: null, duracao_consulta_min: 30 }));

      expect(tela().querySelector('#conta-crm')).toBeNull();
      await preencher('conta-nome', 'Bruno T. Teixeira');
      await enviar();
      const pedido = pedidoDeEdicao(5);

      expect(pedido.request.body).toEqual({ name: 'Bruno T. Teixeira', email: 'bruno@exemplo.test' });
      pedido.flush(conta({ id: 5, role: 'recepcionista' }));
    });

    it('409 de e-mail repetido aparece no formulário', async () => {
      await abrirEdicao(conta());
      await enviar();
      pedidoDeEdicao().flush({ detail: 'Este e-mail já pertence a outra conta.' }, { status: 409, statusText: 'Conflict' });
      await harness.fixture.whenStable();

      expect(tela().querySelector('.conta__erro')?.textContent?.trim()).toBe('Este e-mail já pertence a outra conta.');
      expect(tela().querySelector('.conta__salvo')).toBeNull();
    });

    it('recém-criada e sem senha: avisa, foca o aviso e oferece o link de senha, que abre o modal da conta', async () => {
      await abrirEdicao(conta({ id: 20 }), '/admin/usuarios/20/editar?criada=1');

      const aviso = tela().querySelector<HTMLElement>('.conta__criada');
      expect(aviso?.textContent).toBe('Conta criada sem senha. Gere o link de senha para a pessoa criar a própria senha e entrar.');
      expect(document.activeElement).toBe(aviso);
      expect(tela().querySelector('.conta__acesso')?.textContent).toContain('Sem senha');

      tela().querySelector<HTMLButtonElement>('.conta__gerar-link')!.click();
      await harness.fixture.whenStable();
      controle.expectOne(req => req.method === 'POST' && req.url === `${API}/admin/users/20/link-de-senha`)
        .flush({ email_mascarado: 'fe***@exemplo.test', expira_em: '2026-11-12T15:30:00Z', link: null, envio: 'enviado' }, { status: 201, statusText: 'Created' });
      await harness.fixture.whenStable();
      expect(document.querySelector('app-link-de-senha-modal')?.textContent).toContain('fe***@exemplo.test');

      document.querySelector<HTMLButtonElement>('app-link-de-senha-modal .btn-secondary')!.click();
      await harness.fixture.whenStable();
      expect(document.querySelector('app-link-de-senha-modal')).toBeNull();
      expect(document.activeElement).toBe(tela().querySelector('.conta__gerar-link'));
    });

    it('conta com senha não oferece o link nem o aviso de criada', async () => {
      await abrirEdicao(conta({ tem_senha: true }), '/admin/usuarios/6/editar?criada=1');

      expect(tela().querySelector('.conta__gerar-link')).toBeNull();
      expect(tela().querySelector('.conta__criada')).toBeNull();
      expect(tela().querySelector('.conta__acesso')?.textContent).toContain('Senha criada');
    });

    it('conta inativa e sem senha pede para ativar antes do link', async () => {
      await abrirEdicao(conta({ is_active: false }));

      expect(tela().querySelector('.conta__gerar-link')).toBeNull();
      expect(tela().querySelector('.conta__dica')?.textContent).toContain('ative-a em Usuários');
    });

    it.each([
      ['paciente', 'A conta de paciente não é editada por aqui'],
      ['administrador', 'Contas de administrador, inclusive a sua, não são alteradas por aqui.']
    ] as const)('conta de %s não abre formulário', async (role, texto) => {
      await abrirEdicao(conta({ id: 3, role, specialty: null, specialty_nome: null, crm: null }));

      expect(tela().querySelector('form')).toBeNull();
      expect(tela().querySelector('.conta__fora')?.textContent).toContain(texto);
    });

    it('médico com especialidade inativa: ela continua no select, marcada, e salvar sem trocar a mantém', async () => {
      await abrirEdicao(conta({ specialty: 'neurologia', specialty_nome: 'Neurologia' }));

      expect(opcoesDaEspecialidade()).toEqual(['Selecione...', 'Cardiologia', 'Clínica Geral', 'Medicina do Esporte', 'Neurologia (inativa)', 'Pediatria']);
      expect(campo<HTMLSelectElement>('conta-especialidade').value).toBe('neurologia');
      await enviar();
      const pedido = pedidoDeEdicao();

      expect(pedido.request.body.specialty).toBe('neurologia');
      pedido.flush(conta({ specialty: 'neurologia', specialty_nome: 'Neurologia' }));
    });

    it('a conta de recepção não pede a lista de especialidades', async () => {
      await abrirEdicao(conta({ id: 5, role: 'recepcionista', specialty: null, specialty_nome: null, crm: null }));

      controle.expectNone(LISTA_DE_ESPECIALIDADES);
    });

    it('falha ao carregar a lista: aviso no campo e Tentar de novo', async () => {
      await abrir('/admin/usuarios/6/editar');
      controle.expectOne(`${API}/admin/users/6`).flush(conta());
      await harness.fixture.whenStable();
      controle.expectOne(LISTA_DE_ESPECIALIDADES).flush(null, { status: 500, statusText: 'erro' });
      await harness.fixture.whenStable();

      expect(erroDaEspecialidadeNaTela()).toContain('Não foi possível carregar as especialidades.');
      tela().querySelector<HTMLButtonElement>('#conta-especialidade-erro button')!.click();
      await harness.fixture.whenStable();
      await responderEspecialidades();

      expect(erroDaEspecialidadeNaTela()).toBeUndefined();
      expect(campo<HTMLSelectElement>('conta-especialidade').value).toBe('pediatria');
    });

    it('404 mostra conta não encontrada', async () => {
      await abrir('/admin/usuarios/99/editar');
      controle.expectOne(`${API}/admin/users/99`).flush({ detail: 'Usuário não encontrado.' }, { status: 404, statusText: 'Not Found' });
      await harness.fixture.whenStable();

      expect(tela().querySelector('.mv-estado[role="alert"] h3')?.textContent).toBe('Conta não encontrada.');
    });
  });
});
