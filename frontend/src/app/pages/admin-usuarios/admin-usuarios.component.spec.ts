import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AdminUsuariosComponent } from './admin-usuarios.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { AdminUser } from '../../models/admin.model';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const ADMINISTRADOR: UsuarioSessao = { id: 9, name: 'Ana Gestora', email: 'gestora@medvoice.local', role: 'administrador', specialty: null, patient_id: null };

function conta(alteracoes: Partial<AdminUser> & Pick<AdminUser, 'id' | 'name' | 'role'>): AdminUser {
  return {
    email: `${alteracoes.name.split(' ')[0].toLowerCase()}@exemplo.test`, specialty: null, specialty_nome: null, crm: null, duracao_consulta_min: null,
    is_active: true, tem_senha: true, sem_horario: false, created_at: '2026-06-01T12:00:00Z', ...alteracoes
  };
}

const HELENA = conta({ id: 1, name: 'Dra. Helena Martins', email: 'helena@exemplo.test', role: 'medico', specialty: 'cardiologia', specialty_nome: 'Cardiologia', crm: '123456-SP', duracao_consulta_min: 30 });
const FERNANDA = conta({ id: 6, name: 'Dra. Fernanda Castro', email: 'fernanda@exemplo.test', role: 'medico', specialty: 'pediatria', specialty_nome: 'Pediatria e Neonatologia', crm: '345678-SP', duracao_consulta_min: 20, tem_senha: false, sem_horario: true });
const BRUNO = conta({ id: 5, name: 'Bruno Teixeira', role: 'recepcionista', is_active: false, tem_senha: false });
const MARIA = conta({ id: 3, name: 'Maria Souza', role: 'paciente' });
const ANA = conta({ id: 9, name: 'Ana Gestora', role: 'administrador' });
const TODAS = [ANA, BRUNO, FERNANDA, HELENA, MARIA];

describe('AdminUsuariosComponent', () => {
  let harness: RouterTestingHarness;
  let controle: HttpTestingController;

  async function abrir(url = '/admin/usuarios'): Promise<void> {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: ADMINISTRADOR }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/usuarios', component: AdminUsuariosComponent }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, AdminUsuariosComponent);
  }

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function tela(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function pedidoDaLista(): TestRequest {
    return controle.expectOne(req => req.method === 'GET' && req.url === `${API}/admin/users`);
  }

  async function responderLista(contas: AdminUser[] = TODAS): Promise<TestRequest> {
    const pedido = pedidoDaLista();
    pedido.flush(contas);
    await harness.fixture.whenStable();
    return pedido;
  }

  function linha(nome: string): HTMLElement {
    const achada = Array.from(tela().querySelectorAll<HTMLElement>('.usuarios__linha')).find(l => l.querySelector('.usuarios__nome')?.textContent === nome);
    if (!achada) throw new Error(`linha de ${nome} não está na tela`);
    return achada;
  }

  function acoes(nome: string): string[] {
    return Array.from(linha(nome).querySelectorAll('.usuarios__acoes a, .usuarios__acoes button')).map(b => b.textContent?.trim() ?? '');
  }

  function botaoDa(nome: string, texto: string): HTMLButtonElement {
    const achado = Array.from(linha(nome).querySelectorAll<HTMLButtonElement>('.usuarios__acoes button')).find(b => b.textContent?.trim() === texto);
    if (!achado) throw new Error(`botão ${texto} não está na linha de ${nome}`);
    return achado;
  }

  function abas(): HTMLButtonElement[] {
    return Array.from(tela().querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  }

  function selos(nome: string): string[] {
    return Array.from(linha(nome).querySelectorAll('.mv-selo')).map(s => s.textContent?.trim() ?? '');
  }

  describe('filtros pela URL', () => {
    it('sem filtro: lista todas as contas, com a aba Todos e a situação Todos marcadas', async () => {
      await abrir();
      expect(tela().querySelector('.mv-estado[role="status"]')?.textContent).toContain('Carregando as contas');
      const pedido = await responderLista();

      expect(pedido.request.params.keys()).toEqual([]);
      expect(abas().map(a => a.textContent?.trim())).toEqual(['Médicos', 'Recepção', 'Pacientes', 'Administradores', 'Todos']);
      expect(abas().filter(a => a.getAttribute('aria-selected') === 'true').map(a => a.textContent?.trim())).toEqual(['Todos']);
      expect(tela().querySelector<HTMLSelectElement>('#filtro-situacao')?.value).toBe('todos');
      expect(tela().querySelectorAll('.usuarios__linha').length).toBe(5);
      expect(tela().querySelector('.usuarios__resumo')?.textContent).toBe('5 contas');
    });

    it('?role=medico&ativo=false pede o filtro ao back e marca a aba e a situação', async () => {
      await abrir('/admin/usuarios?role=medico&ativo=false');
      const pedido = await responderLista([]);

      expect(pedido.request.params.get('role')).toBe('medico');
      expect(pedido.request.params.get('ativo')).toBe('false');
      expect(tela().querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('Médicos');
      expect(tela().querySelector<HTMLSelectElement>('#filtro-situacao')?.value).toBe('inativos');
      expect(tela().querySelector('.usuarios__vazio')?.textContent).toContain('Nenhuma conta neste filtro');
    });

    it('papel ou situação desconhecidos na URL valem como "todos"', async () => {
      await abrir('/admin/usuarios?role=diretor&ativo=talvez');
      const pedido = await responderLista();

      expect(pedido.request.params.keys()).toEqual([]);
    });

    it('trocar de aba põe o papel na URL e lista de novo, mantendo a situação', async () => {
      await abrir('/admin/usuarios?ativo=true');
      await responderLista();

      abas()[1].click();
      await harness.fixture.whenStable();
      const pedido = await responderLista([HELENA]);

      expect(TestBed.inject(Router).url).toBe('/admin/usuarios?ativo=true&role=recepcionista');
      expect(pedido.request.params.get('role')).toBe('recepcionista');
      expect(pedido.request.params.get('ativo')).toBe('true');
    });

    it('a aba Todos tira o papel da URL', async () => {
      await abrir('/admin/usuarios?role=paciente');
      await responderLista([MARIA]);

      abas()[4].click();
      await harness.fixture.whenStable();
      await responderLista();

      expect(TestBed.inject(Router).url).toBe('/admin/usuarios');
    });

    it('setas trocam de aba e levam o foco junto', async () => {
      await abrir();
      await responderLista();

      tela().querySelector('[role="tablist"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await harness.fixture.whenStable();
      await responderLista([HELENA]);

      expect(TestBed.inject(Router).url).toBe('/admin/usuarios?role=medico');
      expect(document.activeElement).toBe(abas()[0]);
    });

    it('trocar a situação põe ativo na URL; Todos tira', async () => {
      await abrir('/admin/usuarios?role=medico');
      await responderLista([HELENA]);
      const situacao = tela().querySelector<HTMLSelectElement>('#filtro-situacao')!;

      situacao.value = 'ativos';
      situacao.dispatchEvent(new Event('change'));
      await harness.fixture.whenStable();
      await responderLista([HELENA]);
      expect(TestBed.inject(Router).url).toBe('/admin/usuarios?role=medico&ativo=true');

      situacao.value = 'todos';
      situacao.dispatchEvent(new Event('change'));
      await harness.fixture.whenStable();
      await responderLista([HELENA]);
      expect(TestBed.inject(Router).url).toBe('/admin/usuarios?role=medico');
    });

    it('falha ao listar mostra o erro e o Tentar novamente pede de novo', async () => {
      await abrir();
      pedidoDaLista().flush({ detail: 'erro' }, { status: 500, statusText: 'erro' });
      await harness.fixture.whenStable();

      expect(tela().querySelector('.mv-estado[role="alert"]')?.textContent).toContain('Não foi possível carregar as contas');
      tela().querySelector<HTMLButtonElement>('.mv-estado[role="alert"] button')!.click();
      await harness.fixture.whenStable();
      await responderLista();

      expect(tela().querySelectorAll('.usuarios__linha').length).toBe(5);
    });
  });

  describe('linhas', () => {
    beforeEach(async () => {
      await abrir();
      await responderLista();
    });

    it('médico mostra especialidade, CRM e duração; quem não é médico fica sem registro', () => {
      expect(Array.from(linha('Dra. Fernanda Castro').querySelectorAll('.usuarios__registro span')).map(s => s.textContent?.trim())).toEqual(['Pediatria e Neonatologia', 'CRM 345678-SP', '20 min por consulta']);
      expect(linha('Bruno Teixeira').querySelector('.usuarios__registro')?.textContent?.trim()).toBe('—');
      expect(linha('Bruno Teixeira').querySelector('.usuarios__papel')?.textContent).toBe('Recepcionista');
    });

    it('a situação sai em texto, com ícone, e "Sem senha" quando a conta ainda não criou a senha', () => {
      expect(selos('Dra. Helena Martins')).toEqual(['Ativo']);
      expect(selos('Dra. Fernanda Castro')).toEqual(['Ativo', 'Sem senha', 'Sem horário']);
      expect(selos('Bruno Teixeira')).toEqual(['Inativo', 'Sem senha']);
      expect(linha('Bruno Teixeira').querySelectorAll('.mv-selo svg[aria-hidden="true"]').length).toBe(2);
    });

    it.each([
      ['Dra. Helena Martins', ['Editar', 'Horários', 'Inativar', 'Excluir']],
      ['Dra. Fernanda Castro', ['Editar', 'Horários', 'Inativar', 'Gerar link de senha', 'Excluir']],
      ['Bruno Teixeira', ['Editar', 'Ativar', 'Excluir']],
      ['Maria Souza', ['Inativar']],
      ['Ana Gestora', []]
    ])('%s tem as ações %j', (nome, esperadas) => {
      expect(acoes(nome)).toEqual(esperadas);
    });

    it('Editar leva à edição da conta, e Nova conta à criação', () => {
      const editar = linha('Dra. Fernanda Castro').querySelector<HTMLAnchorElement>('.usuarios__editar');

      expect(editar?.getAttribute('href')).toBe('/admin/usuarios/6/editar');
      expect(editar?.getAttribute('aria-label')).toBe('Editar a conta de Dra. Fernanda Castro');
      expect(tela().querySelector('.usuarios__nova')?.getAttribute('href')).toBe('/admin/usuarios/novo');
      expect(linha('Maria Souza').querySelector('.usuarios__editar')).toBeNull();
    });

    it('Nova conta fica na linha de ação, entre o título e os filtros', () => {
      const cabecalho = tela().querySelector('.mv-cabecalho-pagina');
      const nova = tela().querySelector('.usuarios__nova');

      expect(cabecalho?.querySelector('a')).toBeNull();
      expect(nova?.closest('.mv-acao-pagina')).not.toBeNull();
      expect(seguido(cabecalho, nova)).toBe(true);
      expect(seguido(nova, tela().querySelector('.usuarios__filtros'))).toBe(true);
    });

    it('a conta de administrador diz que não é alterada por aqui', () => {
      expect(linha('Ana Gestora').querySelector('.usuarios__acoes')?.textContent?.trim()).toBe('Conta de administrador');
    });

    it('Horários leva à grade de atendimento do médico e diz de quem é', () => {
      const horarios = linha('Dra. Helena Martins').querySelector<HTMLAnchorElement>('.usuarios__horarios');

      expect(horarios?.getAttribute('href')).toBe('/admin/usuarios/1/horarios');
      expect(horarios?.getAttribute('aria-label')).toBe('Horários de atendimento de Dra. Helena Martins');
      expect(linha('Bruno Teixeira').querySelector('.usuarios__horarios')).toBeNull();
    });

    it('"Sem horário" só aparece no médico marcado pelo back, com ícone', () => {
      expect(linha('Dra. Fernanda Castro').querySelector('.usuarios__selo-horario svg[aria-hidden="true"]')).not.toBeNull();
      expect(tela().querySelectorAll('.usuarios__selo-horario').length).toBe(1);
    });

    it('os botões dizem de quem é a conta para o leitor de tela', () => {
      expect(botaoDa('Dra. Fernanda Castro', 'Excluir').getAttribute('aria-label')).toBe('Excluir a conta de Dra. Fernanda Castro');
      expect(botaoDa('Bruno Teixeira', 'Ativar').getAttribute('aria-label')).toBe('Ativar a conta de Bruno Teixeira');
    });
  });

  describe('ativar e inativar', () => {
    beforeEach(async () => {
      await abrir();
      await responderLista();
    });

    it('inativar faz POST, troca a linha pela resposta e avisa', async () => {
      botaoDa('Dra. Helena Martins', 'Inativar').click();
      await harness.fixture.whenStable();
      expect(botaoDa('Dra. Helena Martins', 'Salvando...').disabled).toBe(true);
      expect(botaoDa('Maria Souza', 'Inativar').disabled).toBe(true);

      const pedido = controle.expectOne(`${API}/admin/users/1/inativar`);
      expect(pedido.request.method).toBe('POST');
      pedido.flush({ ...HELENA, is_active: false });
      await harness.fixture.whenStable();

      expect(selos('Dra. Helena Martins')).toEqual(['Inativo']);
      expect(acoes('Dra. Helena Martins')).toEqual(['Editar', 'Horários', 'Ativar', 'Excluir']);
      expect(tela().querySelector('.usuarios__aviso[role="status"]')?.textContent).toBe('Conta de Dra. Helena Martins inativada.');
    });

    it('o foco continua no botão depois de inativar', async () => {
      const botao = botaoDa('Maria Souza', 'Inativar');
      botao.focus();
      botao.click();
      controle.expectOne(`${API}/admin/users/3/inativar`).flush({ ...MARIA, is_active: false });
      await harness.fixture.whenStable();

      expect(document.activeElement).toBe(botaoDa('Maria Souza', 'Ativar'));
    });

    it('reativar uma conta sem senha volta a oferecer o link e avisa que falta a senha', async () => {
      botaoDa('Bruno Teixeira', 'Ativar').click();
      controle.expectOne(`${API}/admin/users/5/ativar`).flush({ ...BRUNO, is_active: true });
      await harness.fixture.whenStable();

      expect(acoes('Bruno Teixeira')).toEqual(['Editar', 'Inativar', 'Gerar link de senha', 'Excluir']);
      expect(tela().querySelector('.usuarios__aviso')?.textContent).toBe('Conta de Bruno Teixeira ativada. Ela ainda não tem senha: gere um novo link de senha.');
    });

    it('inativar uma conta sem senha tira o link da linha', async () => {
      botaoDa('Dra. Fernanda Castro', 'Inativar').click();
      controle.expectOne(`${API}/admin/users/6/inativar`).flush({ ...FERNANDA, is_active: false });
      await harness.fixture.whenStable();

      expect(acoes('Dra. Fernanda Castro')).toEqual(['Editar', 'Horários', 'Ativar', 'Excluir']);
    });

    it('409 do back aparece como alerta e a linha não muda', async () => {
      botaoDa('Maria Souza', 'Inativar').click();
      controle.expectOne(`${API}/admin/users/3/inativar`).flush({ detail: 'Contas de administrador, inclusive a sua, não são alteradas por aqui.' }, { status: 409, statusText: 'Conflict' });
      await harness.fixture.whenStable();

      expect(tela().querySelector('.usuarios__aviso[role="alert"]')?.textContent).toBe('Contas de administrador, inclusive a sua, não são alteradas por aqui.');
      expect(acoes('Maria Souza')).toEqual(['Inativar']);
    });

    it('erro sem detalhe dá a mensagem genérica da ação', async () => {
      botaoDa('Bruno Teixeira', 'Ativar').click();
      controle.expectOne(`${API}/admin/users/5/ativar`).flush({ detail: 'erro' }, { status: 500, statusText: 'erro' });
      await harness.fixture.whenStable();

      expect(tela().querySelector('.usuarios__aviso[role="alert"]')?.textContent).toBe('Não foi possível ativar a conta agora. Tente novamente.');
    });
  });

  describe('link de senha', () => {
    it('abre o modal da conta, gera o link e devolve o foco ao botão ao fechar', async () => {
      await abrir();
      await responderLista();
      const botao = botaoDa('Dra. Fernanda Castro', 'Gerar link de senha');
      botao.focus();
      botao.click();
      await harness.fixture.whenStable();

      expect(tela().ownerDocument.querySelector('app-link-de-senha-modal h3')?.textContent).toBe('Link de senha de Dra. Fernanda Castro');
      controle.expectOne(`${API}/admin/users/6/link-de-senha`).flush({ email_mascarado: 'fe***@exemplo.test', expira_em: '2026-11-12T15:30:00Z', link: null, envio: 'enviado' }, { status: 201, statusText: 'Created' });
      await harness.fixture.whenStable();

      tela().ownerDocument.querySelector<HTMLButtonElement>('app-link-de-senha-modal .btn-secondary')!.click();
      await harness.fixture.whenStable();

      expect(tela().ownerDocument.querySelector('app-link-de-senha-modal')).toBeNull();
      expect(document.activeElement).toBe(botaoDa('Dra. Fernanda Castro', 'Gerar link de senha'));
    });
  });

  describe('exclusão', () => {
    beforeEach(async () => {
      await abrir();
      await responderLista();
    });

    function modal(): HTMLElement | null {
      return tela().ownerDocument.querySelector<HTMLElement>('app-excluir-conta-modal');
    }

    function botaoDoModal(texto: string): HTMLButtonElement {
      return Array.from(modal()!.querySelectorAll<HTMLButtonElement>('.modal-actions button')).find(b => b.textContent?.trim() === texto)!;
    }

    async function confirmarCom(email: string): Promise<void> {
      botaoDa('Dra. Fernanda Castro', 'Excluir').click();
      await harness.fixture.whenStable();
      botaoDoModal('Continuar').click();
      await harness.fixture.whenStable();
      const campo = modal()!.querySelector<HTMLInputElement>('#excluir-conta-email')!;
      campo.value = email;
      campo.dispatchEvent(new Event('input'));
      await harness.fixture.whenStable();
    }

    it('com o e-mail certo, exclui, tira a linha, avisa e leva o foco ao aviso', async () => {
      await confirmarCom('fernanda@exemplo.test');
      botaoDoModal('Excluir').click();
      const pedido = controle.expectOne(req => req.method === 'DELETE' && req.url === `${API}/admin/users/6`);

      expect(pedido.request.params.get('confirmacao')).toBe('fernanda@exemplo.test');
      pedido.flush(null, { status: 204, statusText: 'No Content' });
      await harness.fixture.whenStable();

      expect(modal()).toBeNull();
      expect(tela().querySelector('.usuarios__aviso')?.textContent).toBe('Conta de Dra. Fernanda Castro excluída.');
      expect(Array.from(tela().querySelectorAll('.usuarios__nome')).map(n => n.textContent)).not.toContain('Dra. Fernanda Castro');
      expect(tela().querySelector('.usuarios__resumo')?.textContent).toBe('4 contas');
      expect(document.activeElement).toBe(tela().querySelector('.usuarios__aviso'));
    });

    it('com o e-mail de outra conta, o Excluir não sai do lugar', async () => {
      await confirmarCom('helena@exemplo.test');

      expect(botaoDoModal('Excluir').disabled).toBe(true);
      botaoDoModal('Excluir').click();
      controle.expectNone(req => req.method === 'DELETE');
      expect(linha('Dra. Fernanda Castro')).toBeTruthy();
    });

    it('"Inativar em vez disso" fecha o modal e inativa a conta', async () => {
      botaoDa('Dra. Fernanda Castro', 'Excluir').click();
      await harness.fixture.whenStable();
      botaoDoModal('Inativar em vez disso').click();
      await harness.fixture.whenStable();

      expect(modal()).toBeNull();
      controle.expectOne(`${API}/admin/users/6/inativar`).flush({ ...FERNANDA, is_active: false });
      await harness.fixture.whenStable();
      expect(selos('Dra. Fernanda Castro')).toEqual(['Inativo', 'Sem senha', 'Sem horário']);
    });

    it('Cancelar fecha sem pedido e devolve o foco ao Excluir da linha', async () => {
      const botao = botaoDa('Dra. Fernanda Castro', 'Excluir');
      botao.focus();
      botao.click();
      await harness.fixture.whenStable();
      botaoDoModal('Cancelar').click();
      await harness.fixture.whenStable();

      expect(modal()).toBeNull();
      expect(document.activeElement).toBe(botao);
    });
  });
});

function seguido(antes: Element | null, depois: Element | null): boolean {
  return !!antes && !!depois && (antes.compareDocumentPosition(depois) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}
