import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AdminEspecialidadesComponent, nomeValido } from './admin-especialidades.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { EspecialidadeCadastrada } from '../../models/specialty.model';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const LISTA = `${API}/admin/especialidades`;

const ADMINISTRADOR: UsuarioSessao = { id: 9, name: 'Ana Gestora', email: 'gestora@medvoice.local', role: 'administrador', specialty: null, patient_id: null };

const CARDIOLOGIA: EspecialidadeCadastrada = { code: 'cardiologia', name: 'Cardiologia', is_active: true, medicos_ativos: 2, medicos: 3 };
const DERMATOLOGIA: EspecialidadeCadastrada = { code: 'dermatologia', name: 'Dermatologia', is_active: true, medicos_ativos: 0, medicos: 0 };
const NEUROLOGIA: EspecialidadeCadastrada = { code: 'neurologia', name: 'Neurologia', is_active: false, medicos_ativos: 0, medicos: 1 };
const PEDIATRIA: EspecialidadeCadastrada = { code: 'pediatria', name: 'Pediatria', is_active: true, medicos_ativos: 1, medicos: 1 };
const TODAS = [PEDIATRIA, CARDIOLOGIA, NEUROLOGIA, DERMATOLOGIA];

describe('AdminEspecialidadesComponent', () => {
  let harness: RouterTestingHarness;
  let controle: HttpTestingController;

  async function abrir(): Promise<void> {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: ADMINISTRADOR }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/especialidades', component: AdminEspecialidadesComponent }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin/especialidades', AdminEspecialidadesComponent);
  }

  async function abrirComLista(lista: EspecialidadeCadastrada[] = TODAS): Promise<void> {
    await abrir();
    controle.expectOne(req => req.method === 'GET' && req.url === LISTA).flush(lista);
    await estavel();
  }

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  async function estavel(): Promise<void> {
    await harness.fixture.whenStable();
  }

  function tela(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function nomes(): string[] {
    return Array.from(tela().querySelectorAll('.especialidades__nome')).map(n => n.textContent?.trim() ?? '');
  }

  function linha(code: string): HTMLElement {
    const achada = tela().querySelector<HTMLElement>(`.especialidades__linha[data-code="${code}"]`);
    if (!achada) throw new Error(`linha de ${code} não está na tela`);
    return achada;
  }

  function acoes(code: string): string[] {
    return Array.from(linha(code).querySelectorAll('.especialidades__acoes button')).map(b => b.textContent?.trim() ?? '');
  }

  function botao(code: string, texto: string): HTMLButtonElement {
    const achado = Array.from(linha(code).querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.trim() === texto);
    if (!achado) throw new Error(`botão ${texto} não está na linha de ${code}`);
    return achado;
  }

  function aviso(): HTMLElement | null {
    return tela().querySelector<HTMLElement>('.especialidades__aviso');
  }

  async function digitar(campo: HTMLInputElement, valor: string): Promise<void> {
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    await estavel();
  }

  function campoNovo(): HTMLInputElement {
    return tela().querySelector<HTMLInputElement>('#nova-especialidade')!;
  }

  async function adicionar(valor: string): Promise<void> {
    await digitar(campoNovo(), valor);
    tela().querySelector<HTMLButtonElement>('.especialidades__adicionar')!.click();
    await estavel();
  }

  function erroDoNovo(): string | undefined {
    return tela().querySelector('#nova-especialidade-erro')?.textContent?.trim();
  }

  describe('lista', () => {
    it('mostra o carregamento e depois as especialidades por nome, com situação, médicos e resumo', async () => {
      await abrir();
      expect(tela().querySelector('.mv-estado[role="status"]')?.textContent).toContain('Carregando as especialidades');
      controle.expectOne(LISTA).flush(TODAS);
      await estavel();

      expect(nomes()).toEqual(['Cardiologia', 'Dermatologia', 'Neurologia', 'Pediatria']);
      expect(linha('cardiologia').querySelector('.especialidades__situacao')?.textContent?.trim()).toBe('Ativa');
      expect(linha('neurologia').querySelector('.especialidades__situacao')?.textContent?.trim()).toBe('Inativa');
      expect(linha('cardiologia').querySelector('.especialidades__medicos')?.textContent?.trim()).toBe('2 ativos de 3');
      expect(linha('pediatria').querySelector('.especialidades__medicos')?.textContent?.trim()).toBe('1 ativo de 1');
      expect(linha('dermatologia').querySelector('.especialidades__medicos')?.textContent?.trim()).toBe('Nenhum médico');
      expect(tela().querySelector('.especialidades__resumo')?.textContent).toBe('4 especialidades · 3 ativas');
    });

    it('Excluir só aparece na especialidade sem nenhum médico, nem inativo', async () => {
      await abrirComLista();

      expect(acoes('dermatologia')).toEqual(['Renomear', 'Inativar', 'Excluir']);
      expect(acoes('neurologia')).toEqual(['Renomear', 'Ativar']);
      expect(acoes('cardiologia')).toEqual(['Renomear', 'Inativar']);
    });

    it('falha ao carregar: mensagem e Tentar novamente, que pede de novo', async () => {
      await abrir();
      controle.expectOne(LISTA).flush(null, { status: 500, statusText: 'Erro' });
      await estavel();

      expect(tela().querySelector('.mv-estado[role="alert"]')?.textContent).toContain('Não foi possível carregar as especialidades');
      tela().querySelector<HTMLButtonElement>('.mv-estado button')!.click();
      controle.expectOne(LISTA).flush([CARDIOLOGIA]);
      await estavel();

      expect(nomes()).toEqual(['Cardiologia']);
    });

    it('sem nenhuma especialidade: estado vazio', async () => {
      await abrirComLista([]);

      expect(tela().querySelector('.especialidades__vazio')?.textContent).toContain('Nenhuma especialidade cadastrada');
    });
  });

  describe('criar', () => {
    it.each([
      ['vazio', ''],
      ['uma letra', ' a '],
      ['só símbolos', '!!! ---'],
      ['acima de 60', 'x'.repeat(61)]
    ])('nome inválido (%s) não chama o servidor e explica no campo', async (_caso, valor) => {
      await abrirComLista();
      await adicionar(valor);

      expect(erroDoNovo()).toBe('Informe o nome, com 2 a 60 caracteres e ao menos uma letra ou um número.');
      expect(campoNovo().getAttribute('aria-invalid')).toBe('true');
      controle.expectNone(req => req.method === 'POST');
    });

    it('nome válido vai sem espaços nas pontas, entra na lista em ordem e limpa o campo', async () => {
      await abrirComLista();
      await adicionar('  Ortopedia  ');
      const pedido = controle.expectOne(req => req.method === 'POST' && req.url === LISTA);

      expect(pedido.request.body).toEqual({ name: 'Ortopedia' });
      expect(tela().querySelector('.especialidades__adicionar')?.textContent?.trim()).toBe('Adicionando...');
      pedido.flush({ code: 'ortopedia', name: 'Ortopedia', is_active: true, medicos_ativos: 0, medicos: 0 }, { status: 201, statusText: 'Created' });
      await estavel();

      expect(nomes()).toEqual(['Cardiologia', 'Dermatologia', 'Neurologia', 'Ortopedia', 'Pediatria']);
      expect(campoNovo().value).toBe('');
      expect(aviso()?.textContent).toBe('Especialidade Ortopedia adicionada.');
      expect(aviso()?.getAttribute('role')).toBe('status');
    });

    it('409 do nome repetido aparece no campo, com a frase do servidor', async () => {
      await abrirComLista();
      await adicionar('cardiologia');
      controle.expectOne(req => req.method === 'POST').flush({ detail: 'Já existe uma especialidade com esse nome.' }, { status: 409, statusText: 'Conflict' });
      await estavel();

      expect(erroDoNovo()).toBe('Já existe uma especialidade com esse nome.');
      expect(campoNovo().value).toBe('cardiologia');
      expect(nomes().length).toBe(4);
    });

    it.each([
      [422, 'Informe o nome, com 2 a 60 caracteres e ao menos uma letra ou um número.'],
      [0, 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.'],
      [500, 'Não foi possível adicionar a especialidade agora. Tente novamente.']
    ])('resposta %s vira mensagem no campo', async (status, mensagem) => {
      await abrirComLista();
      await adicionar('Ortopedia');
      controle.expectOne(req => req.method === 'POST').flush({ detail: [] }, { status, statusText: 'x' });
      await estavel();

      expect(erroDoNovo()).toBe(mensagem);
    });

    it('digitar de novo apaga o erro do campo', async () => {
      await abrirComLista();
      await adicionar('');
      await digitar(campoNovo(), 'Or');

      expect(erroDoNovo()).toBeUndefined();
    });
  });

  describe('renomear', () => {
    function campoEdicao(code: string): HTMLInputElement {
      return linha(code).querySelector<HTMLInputElement>(`#nome-${code}`)!;
    }

    it('Renomear abre o campo na linha com o nome atual e o foco nele; as outras ações ficam travadas', async () => {
      await abrirComLista();
      botao('pediatria', 'Renomear').click();
      await estavel();

      expect(campoEdicao('pediatria').value).toBe('Pediatria');
      expect(document.activeElement).toBe(campoEdicao('pediatria'));
      expect(botao('cardiologia', 'Inativar').disabled).toBe(true);
      expect(botao('dermatologia', 'Excluir').disabled).toBe(true);
    });

    it('Esc cancela sem chamar o servidor e devolve o foco ao Renomear', async () => {
      await abrirComLista();
      botao('pediatria', 'Renomear').click();
      await estavel();
      await digitar(campoEdicao('pediatria'), 'Outra');
      campoEdicao('pediatria').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await estavel();

      expect(linha('pediatria').querySelector('input')).toBeNull();
      expect(nomes()).toContain('Pediatria');
      expect(document.activeElement).toBe(botao('pediatria', 'Renomear'));
      controle.expectNone(req => req.method === 'PUT');
    });

    it('o mesmo nome fecha o campo sem chamar o servidor', async () => {
      await abrirComLista();
      botao('pediatria', 'Renomear').click();
      await estavel();
      botao('pediatria', 'Salvar').click();
      await estavel();

      expect(linha('pediatria').querySelector('input')).toBeNull();
      controle.expectNone(req => req.method === 'PUT');
    });

    it('nome inválido explica no campo e não chama o servidor', async () => {
      await abrirComLista();
      botao('pediatria', 'Renomear').click();
      await estavel();
      await digitar(campoEdicao('pediatria'), '?');
      botao('pediatria', 'Salvar').click();
      await estavel();

      expect(linha('pediatria').querySelector('#nome-erro-pediatria')?.textContent?.trim()).toBe('Informe o nome, com 2 a 60 caracteres e ao menos uma letra ou um número.');
      controle.expectNone(req => req.method === 'PUT');
    });

    it('salvar manda o PUT no código, troca o nome, reordena e avisa', async () => {
      await abrirComLista();
      botao('pediatria', 'Renomear').click();
      await estavel();
      await digitar(campoEdicao('pediatria'), ' Alergologia infantil ');
      botao('pediatria', 'Salvar').click();
      await estavel();
      const pedido = controle.expectOne(req => req.method === 'PUT' && req.url === `${LISTA}/pediatria`);

      expect(pedido.request.body).toEqual({ name: 'Alergologia infantil' });
      pedido.flush({ ...PEDIATRIA, name: 'Alergologia infantil' });
      await estavel();

      expect(nomes()).toEqual(['Alergologia infantil', 'Cardiologia', 'Dermatologia', 'Neurologia']);
      expect(aviso()?.textContent).toBe('Pediatria agora se chama Alergologia infantil.');
      expect(document.activeElement).toBe(botao('pediatria', 'Renomear'));
    });

    it.each([
      [409, { detail: 'Já existe uma especialidade com esse nome.' }, 'Já existe uma especialidade com esse nome.'],
      [404, { detail: 'Especialidade não encontrada.' }, 'Esta especialidade não existe mais.']
    ])('%s fica no campo da linha, que continua aberto', async (status, corpo, mensagem) => {
      await abrirComLista();
      botao('pediatria', 'Renomear').click();
      await estavel();
      await digitar(campoEdicao('pediatria'), 'Cardiologia');
      botao('pediatria', 'Salvar').click();
      await estavel();
      controle.expectOne(req => req.method === 'PUT').flush(corpo, { status, statusText: 'x' });
      await estavel();

      expect(linha('pediatria').querySelector('#nome-erro-pediatria')?.textContent?.trim()).toBe(mensagem);
      expect(campoEdicao('pediatria').value).toBe('Cardiologia');
    });
  });

  describe('ativar e inativar', () => {
    it('Inativar com médico ativo: o 409 do servidor explica o que fazer, e a linha não muda', async () => {
      await abrirComLista();
      botao('cardiologia', 'Inativar').click();
      await estavel();

      expect(botao('cardiologia', 'Salvando...').disabled).toBe(true);
      const detalhe = 'Há 2 médico(s) ativo(s) com esta especialidade. Troque a especialidade deles ou inative as contas antes.';
      controle.expectOne(req => req.method === 'POST' && req.url === `${LISTA}/cardiologia/inativar`).flush({ detail: detalhe }, { status: 409, statusText: 'Conflict' });
      await estavel();

      expect(aviso()?.textContent).toBe(detalhe);
      expect(aviso()?.getAttribute('role')).toBe('alert');
      expect(linha('cardiologia').querySelector('.especialidades__situacao')?.textContent?.trim()).toBe('Ativa');
    });

    it('Inativar sem médico ativo troca o selo e o botão', async () => {
      await abrirComLista();
      botao('dermatologia', 'Inativar').click();
      await estavel();
      controle.expectOne(`${LISTA}/dermatologia/inativar`).flush({ ...DERMATOLOGIA, is_active: false });
      await estavel();

      expect(linha('dermatologia').querySelector('.especialidades__situacao')?.textContent?.trim()).toBe('Inativa');
      expect(acoes('dermatologia')).toEqual(['Renomear', 'Ativar', 'Excluir']);
      expect(aviso()?.textContent).toBe('Especialidade Dermatologia inativada.');
      expect(tela().querySelector('.especialidades__resumo')?.textContent).toBe('4 especialidades · 2 ativas');
    });

    it('Ativar chama o /ativar e avisa', async () => {
      await abrirComLista();
      botao('neurologia', 'Ativar').click();
      await estavel();
      controle.expectOne(req => req.method === 'POST' && req.url === `${LISTA}/neurologia/ativar`).flush({ ...NEUROLOGIA, is_active: true });
      await estavel();

      expect(acoes('neurologia')).toEqual(['Renomear', 'Inativar']);
      expect(aviso()?.textContent).toBe('Especialidade Neurologia ativada.');
    });

    it('sem conexão: mensagem própria', async () => {
      await abrirComLista();
      botao('neurologia', 'Ativar').click();
      await estavel();
      controle.expectOne(`${LISTA}/neurologia/ativar`).error(new ProgressEvent('error'), { status: 0 });
      await estavel();

      expect(aviso()?.textContent).toBe('Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.');
    });
  });

  describe('excluir em dois passos', () => {
    it('o primeiro clique só pergunta, com o foco no Cancelar; Cancelar volta sem chamar o servidor', async () => {
      await abrirComLista();
      botao('dermatologia', 'Excluir').click();
      await estavel();

      expect(linha('dermatologia').querySelector('.especialidades__pergunta')?.textContent).toBe('Excluir Dermatologia? Não dá para desfazer.');
      expect(acoes('dermatologia')).toEqual(['Confirmar exclusão', 'Cancelar']);
      expect(document.activeElement).toBe(botao('dermatologia', 'Cancelar'));
      controle.expectNone(req => req.method === 'DELETE');

      botao('dermatologia', 'Cancelar').click();
      await estavel();

      expect(acoes('dermatologia')).toEqual(['Renomear', 'Inativar', 'Excluir']);
      expect(document.activeElement).toBe(botao('dermatologia', 'Excluir'));
      controle.expectNone(req => req.method === 'DELETE');
    });

    it('Confirmar exclusão manda o DELETE, tira a linha e leva o foco ao aviso', async () => {
      await abrirComLista();
      botao('dermatologia', 'Excluir').click();
      await estavel();
      botao('dermatologia', 'Confirmar exclusão').click();
      await estavel();
      controle.expectOne(req => req.method === 'DELETE' && req.url === `${LISTA}/dermatologia`).flush(null, { status: 204, statusText: 'No Content' });
      await estavel();

      expect(nomes()).toEqual(['Cardiologia', 'Neurologia', 'Pediatria']);
      expect(aviso()?.textContent).toBe('Especialidade Dermatologia excluída.');
      expect(document.activeElement).toBe(aviso());
    });

    it('409 de especialidade em uso: aviso do servidor e a linha fica', async () => {
      await abrirComLista();
      botao('dermatologia', 'Excluir').click();
      await estavel();
      botao('dermatologia', 'Confirmar exclusão').click();
      await estavel();
      const detalhe = 'A especialidade está em uso por alguma conta e não pode ser excluída. Inative a especialidade.';
      controle.expectOne(req => req.method === 'DELETE').flush({ detail: detalhe }, { status: 409, statusText: 'Conflict' });
      await estavel();

      expect(aviso()?.textContent).toBe(detalhe);
      expect(nomes()).toContain('Dermatologia');
      expect(acoes('dermatologia')).toEqual(['Renomear', 'Inativar', 'Excluir']);
    });

    it('404: a especialidade já não existia, a linha sai', async () => {
      await abrirComLista();
      botao('dermatologia', 'Excluir').click();
      await estavel();
      botao('dermatologia', 'Confirmar exclusão').click();
      await estavel();
      controle.expectOne(req => req.method === 'DELETE').flush({ detail: 'x' }, { status: 404, statusText: 'Not Found' });
      await estavel();

      expect(nomes()).not.toContain('Dermatologia');
      expect(aviso()?.textContent).toBe('Esta especialidade já tinha sido excluída.');
    });
  });
});

describe('nomeValido', () => {
  it.each([
    ['Ortopedia', true],
    ['  ab  ', true],
    ['Clínica Geral', true],
    ['ã', false],
    ['çã', true],
    ['--', false],
    ['日本', false],
    ['x'.repeat(60), true],
    ['x'.repeat(61), false]
  ])('%j → %s', (nome, esperado) => {
    expect(nomeValido(nome)).toBe(esperado);
  });
});
