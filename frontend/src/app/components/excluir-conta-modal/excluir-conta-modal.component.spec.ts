import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ExcluirContaModalComponent } from './excluir-conta-modal.component';
import { AdminUser } from '../../models/admin.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

function contaDeExemplo(alteracoes: Partial<AdminUser> = {}): AdminUser {
  return {
    id: 6, name: 'Bruno Teixeira', email: 'bruno.teixeira@exemplo.test', role: 'recepcionista', specialty: null, specialty_nome: null, crm: null,
    duracao_consulta_min: null, is_active: true, tem_senha: true, sem_horario: false, created_at: '2026-09-01T12:00:00Z', ...alteracoes
  };
}

describe('ExcluirContaModalComponent', () => {
  let fixture: ComponentFixture<ExcluirContaModalComponent>;
  let controle: HttpTestingController;
  let excluidas: AdminUser[];
  let inativadas: AdminUser[];
  let fechou: number;

  async function abrir(conta: AdminUser = contaDeExemplo()): Promise<void> {
    TestBed.configureTestingModule({
      imports: [ExcluirContaModalComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ExcluirContaModalComponent);
    fixture.componentRef.setInput('conta', conta);
    excluidas = [];
    inativadas = [];
    fechou = 0;
    fixture.componentInstance.excluida.subscribe(c => excluidas.push(c));
    fixture.componentInstance.inativar.subscribe(c => inativadas.push(c));
    fixture.componentInstance.fechar.subscribe(() => (fechou += 1));
    await fixture.whenStable();
  }

  afterEach(() => controle.verify());

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function botao(texto: string): HTMLButtonElement | undefined {
    return Array.from(tela().querySelectorAll<HTMLButtonElement>('.modal-actions button')).find(b => b.textContent?.trim() === texto);
  }

  function rotulosDosBotoes(): string[] {
    return Array.from(tela().querySelectorAll<HTMLButtonElement>('.modal-actions button')).map(b => b.textContent?.trim() ?? '');
  }

  function campo(): HTMLInputElement {
    return tela().querySelector<HTMLInputElement>('#excluir-conta-email')!;
  }

  async function irParaConfirmacao(): Promise<void> {
    botao('Continuar')!.click();
    await fixture.whenStable();
  }

  async function digitar(texto: string): Promise<void> {
    campo().value = texto;
    campo().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  function pedidoDeExclusao(): TestRequest {
    return controle.expectOne(req => req.method === 'DELETE' && req.url === `${API}/admin/users/6`);
  }

  describe('passo 1: aviso', () => {
    it('explica a exclusão, oferece Inativar como alternativa e foca o Cancelar', async () => {
      await abrir();

      expect(tela().querySelector('h3')?.textContent).toContain('Excluir a conta de Bruno Teixeira?');
      expect(tela().textContent).toContain('só é aceita para quem ainda não tem nenhum registro');
      expect(tela().textContent).toContain('inative a conta');
      expect(rotulosDosBotoes()).toEqual(['Cancelar', 'Inativar em vez disso', 'Continuar']);
      expect(document.activeElement).toBe(botao('Cancelar'));
      expect(tela().querySelector('#excluir-conta-email')).toBeNull();
    });

    it('"Inativar em vez disso" avisa a tela, sem pedido de exclusão', async () => {
      await abrir();

      botao('Inativar em vez disso')!.click();

      expect(inativadas.map(c => c.id)).toEqual([6]);
      expect(excluidas).toEqual([]);
    });

    it('conta já inativa não oferece inativar', async () => {
      await abrir(contaDeExemplo({ is_active: false }));

      expect(rotulosDosBotoes()).toEqual(['Cancelar', 'Continuar']);
    });

    it('Cancelar e Esc fecham sem pedido', async () => {
      await abrir();

      botao('Cancelar')!.click();
      tela().querySelector('.modal-overlay')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(fechou).toBe(2);
    });
  });

  describe('passo 2: digitar o e-mail', () => {
    it('pede o e-mail da conta, foca o campo e começa com Excluir desabilitado', async () => {
      await abrir();
      await irParaConfirmacao();

      expect(tela().querySelector('h3')?.textContent).toContain('Confirme a exclusão');
      expect(tela().querySelector('.excluir__email')?.textContent).toBe('bruno.teixeira@exemplo.test');
      expect(document.activeElement).toBe(campo());
      expect(botao('Excluir')!.disabled).toBe(true);
    });

    it.each(['bruno@exemplo.test', 'bruno.teixeira@exemplo.tes', 'outra@exemplo.test', ''])('com "%s" o Excluir fica desabilitado e nada é enviado, nem pelo Enter', async errado => {
      await abrir();
      await irParaConfirmacao();
      await digitar(errado);

      expect(botao('Excluir')!.disabled).toBe(true);
      botao('Excluir')!.click();
      campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      fixture.componentInstance.excluir();

      controle.expectNone(req => req.method === 'DELETE');
      expect(excluidas).toEqual([]);
    });

    it('o e-mail certo, com outras maiúsculas e espaços nas pontas, libera o Excluir e vai como confirmacao, como foi digitado', async () => {
      await abrir();
      await irParaConfirmacao();
      await digitar('  Bruno.Teixeira@EXEMPLO.test ');

      expect(botao('Excluir')!.disabled).toBe(false);
      botao('Excluir')!.click();
      const pedido = pedidoDeExclusao();

      expect(pedido.request.params.get('confirmacao')).toBe('  Bruno.Teixeira@EXEMPLO.test ');
      pedido.flush(null, { status: 204, statusText: 'No Content' });
      expect(excluidas.map(c => c.id)).toEqual([6]);
    });

    it('apagar uma letra depois de conferir desabilita de novo', async () => {
      await abrir();
      await irParaConfirmacao();
      await digitar('bruno.teixeira@exemplo.test');
      expect(botao('Excluir')!.disabled).toBe(false);

      await digitar('bruno.teixeira@exemplo.tes');

      expect(botao('Excluir')!.disabled).toBe(true);
    });

    it('400 do back aparece no modal, que continua aberto no passo 2', async () => {
      await abrir();
      await irParaConfirmacao();
      await digitar('bruno.teixeira@exemplo.test');
      botao('Excluir')!.click();
      pedidoDeExclusao().flush({ detail: 'Para excluir, confirme digitando o e-mail da conta.' }, { status: 400, statusText: 'Bad Request' });
      await fixture.whenStable();

      expect(tela().querySelector('.excluir__erro[role="alert"]')?.textContent).toBe('Para excluir, confirme digitando o e-mail da conta.');
      expect(botao('Excluir')!.disabled).toBe(false);
      expect(document.activeElement).toBe(campo());
      expect(excluidas).toEqual([]);
    });

    it('409 (conta com registros) mostra o motivo e troca o Excluir por Inativar a conta', async () => {
      await abrir();
      await irParaConfirmacao();
      await digitar('bruno.teixeira@exemplo.test');
      botao('Excluir')!.click();
      pedidoDeExclusao().flush({ detail: 'A conta tem registros no sistema e não pode ser excluída. Inative a conta.' }, { status: 409, statusText: 'Conflict' });
      await fixture.whenStable();

      expect(tela().querySelector('.excluir__erro')?.textContent).toContain('Inative a conta');
      expect(rotulosDosBotoes()).toEqual(['Cancelar', 'Inativar a conta']);
      expect(campo().disabled).toBe(true);
      expect(document.activeElement).toBe(botao('Inativar a conta'));

      botao('Inativar a conta')!.click();
      expect(inativadas.map(c => c.id)).toEqual([6]);
      expect(excluidas).toEqual([]);
    });

    it('409 numa conta já inativa só explica, sem botão de inativar', async () => {
      await abrir(contaDeExemplo({ is_active: false }));
      await irParaConfirmacao();
      await digitar('bruno.teixeira@exemplo.test');
      botao('Excluir')!.click();
      pedidoDeExclusao().flush({ detail: 'A conta tem registros no sistema e não pode ser excluída. Inative a conta.' }, { status: 409, statusText: 'Conflict' });
      await fixture.whenStable();

      expect(rotulosDosBotoes()).toEqual(['Cancelar']);
      expect(tela().textContent).toContain('A conta já está inativa');
      expect(document.activeElement).toBe(botao('Cancelar'));
    });

    async function recusarPorRegistros(conta: AdminUser): Promise<void> {
      await abrir(conta);
      await irParaConfirmacao();
      await digitar(conta.email);
      botao('Excluir')!.click();
      pedidoDeExclusao().flush({ detail: 'A conta tem registros no sistema e não pode ser excluída. Inative a conta.' }, { status: 409, statusText: 'Conflict' });
      await fixture.whenStable();
    }

    function dicaDaGrade(): string | undefined {
      return tela().querySelector('.excluir__dica-grade')?.textContent?.trim();
    }

    const MEDICO = { role: 'medico', specialty: 'pediatria', crm: '345678-SP', duracao_consulta_min: 30 } as const;

    it('409 de médico com grade de horários dá a dica de salvar a grade vazia', async () => {
      await recusarPorRegistros(contaDeExemplo({ ...MEDICO, sem_horario: false }));

      expect(dicaDaGrade()).toBe('Se o único registro for a grade de horários, salve a grade vazia em Horários de atendimento e tente de novo.');
    });

    it.each([
      ['médico sem grade', { ...MEDICO, sem_horario: true }],
      ['recepção', { role: 'recepcionista', sem_horario: false }]
    ] as const)('409 de %s não dá a dica da grade', async (_caso, alteracoes) => {
      await recusarPorRegistros(contaDeExemplo(alteracoes));

      expect(tela().querySelector('.excluir__erro')?.textContent).toContain('Inative a conta');
      expect(dicaDaGrade()).toBeUndefined();
    });

    it('médico com grade só vê a dica depois do 409', async () => {
      await abrir(contaDeExemplo({ ...MEDICO, sem_horario: false }));
      await irParaConfirmacao();
      await digitar('bruno.teixeira@exemplo.test');

      expect(dicaDaGrade()).toBeUndefined();
      botao('Excluir')!.click();
      pedidoDeExclusao().flush({ detail: 'Para excluir, confirme digitando o e-mail da conta.' }, { status: 400, statusText: 'Bad Request' });
      await fixture.whenStable();
      expect(dicaDaGrade()).toBeUndefined();
    });

    it('enquanto exclui, os botões ficam desabilitados e um segundo clique não manda outro pedido', async () => {
      await abrir();
      await irParaConfirmacao();
      await digitar('bruno.teixeira@exemplo.test');
      botao('Excluir')!.click();
      await fixture.whenStable();

      expect(botao('Excluindo...')!.disabled).toBe(true);
      expect(botao('Cancelar')!.disabled).toBe(true);
      fixture.componentInstance.excluir();
      pedidoDeExclusao().flush(null, { status: 204, statusText: 'No Content' });
    });

    it('sem conexão mostra a mensagem de rede', async () => {
      await abrir();
      await irParaConfirmacao();
      await digitar('bruno.teixeira@exemplo.test');
      botao('Excluir')!.click();
      pedidoDeExclusao().error(new ProgressEvent('error'), { status: 0 });
      await fixture.whenStable();

      expect(tela().querySelector('.excluir__erro')?.textContent).toContain('Não foi possível conectar ao servidor');
    });
  });
});
