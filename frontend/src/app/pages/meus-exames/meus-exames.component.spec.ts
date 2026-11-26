import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Observable, map, throwError } from 'rxjs';
import { MeusExamesComponent } from './meus-exames.component';
import { AbrirPdfService } from '../../services/abrir-pdf.service';
import { MENSAGEM_SEM_PRONTUARIO } from '../../services/me.service';
import { MeuPedidoDeExame, MeuResultadoDeExame } from '../../models/me.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const PEDIDO: MeuPedidoDeExame = {
  id: 10,
  medico_nome: 'Helena Martins',
  medico_crm: '123456-SP',
  data: '2026-11-03T13:00:00Z',
  indicacao_clinica: 'Investigar anemia',
  exames: [
    { id: 101, descricao: 'Hemograma completo' },
    { id: 102, descricao: 'Ferritina' }
  ]
};

function resultado(campos: Partial<MeuResultadoDeExame>): MeuResultadoDeExame {
  return {
    id: 1,
    exam_request_item_id: null,
    exame_descricao: null,
    titulo: null,
    nome_original: 'resultado.pdf',
    tamanho_bytes: 150 * 1024,
    enviado_pelo_paciente: true,
    data: '2026-11-05T13:00:00Z',
    tem_texto: true,
    ...campos
  };
}

const DO_HEMOGRAMA = resultado({ id: 1, exam_request_item_id: 101, exame_descricao: 'Hemograma completo', nome_original: 'hemo.pdf' });
const DA_CLINICA = resultado({ id: 2, titulo: 'Raio X do tórax', enviado_pelo_paciente: false, tem_texto: false });

describe('MeusExamesComponent', () => {
  let fixture: ComponentFixture<MeusExamesComponent>;
  let controle: HttpTestingController;
  let abrir: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    abrir = vi.fn((arquivo: Observable<Blob>) => arquivo.pipe(map(() => undefined)));
    TestBed.configureTestingModule({
      imports: [MeusExamesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AbrirPdfService, useValue: { abrir } }]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MeusExamesComponent);
    fixture.detectChanges();
  });

  afterEach(() => controle.verify());

  function carregar(pedidos: MeuPedidoDeExame[] = [PEDIDO], resultados: MeuResultadoDeExame[] = [DO_HEMOGRAMA, DA_CLINICA]): void {
    controle.expectOne(`${API}/me/exam-requests`).flush(pedidos);
    controle.expectOne(`${API}/me/exam-results`).flush(resultados);
    fixture.detectChanges();
  }

  function raiz(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function todos(seletor: string): HTMLElement[] {
    return Array.from(raiz().querySelectorAll<HTMLElement>(seletor));
  }

  function clicar(elemento: HTMLElement | null | undefined): void {
    elemento?.click();
    fixture.detectChanges();
  }

  function escolherArquivo(arquivo: File): void {
    const campo = raiz().querySelector<HTMLInputElement>('.envio input[type="file"]')!;
    Object.defineProperty(campo, 'files', { value: { item: () => arquivo, length: 1 }, configurable: true });
    campo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function enviar(): void {
    raiz().querySelector<HTMLFormElement>('.envio')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  function pdf(nome = 'exame.pdf', bytes = 10): File {
    return new File([new Uint8Array(bytes)], nome, { type: 'application/pdf' });
  }

  it('mostra o pedido com médico, CRM, indicação e o estado de cada exame em texto e ícone', () => {
    carregar();

    const pedido = raiz().querySelector('.pedido')!;
    expect(pedido.textContent).toContain('Pedido de 03/11/2026');
    expect(pedido.textContent).toContain('Helena Martins · CRM 123456-SP');
    expect(pedido.textContent).toContain('Investigar anemia');
    const exames = todos('.pedido__exame');
    expect(exames.map(e => e.querySelector('.pedido__descricao')?.textContent)).toEqual(['Hemograma completo', 'Ferritina']);
    expect(exames[0].querySelector('.estado--sucesso')?.textContent).toContain('Com resultado');
    expect(exames[0].querySelector('.estado svg')).not.toBeNull();
    expect(exames[0].querySelector('.resultado__nome')?.textContent).toBe('hemo.pdf');
    expect(exames[0].querySelector('.resultado__meta')?.textContent).toContain('Enviado por você');
    expect(exames[1].querySelector('.estado--alerta')?.textContent).toContain('Aguardando resultado');
    expect(exames[1].querySelector('.resultado')).toBeNull();
  });

  it('o resultado fora de um pedido vai para Outros resultados, com a origem', () => {
    carregar();

    const avulsos = todos('.resultados--avulsos .resultado');
    expect(avulsos).toHaveLength(1);
    expect(avulsos[0].textContent).toContain('Raio X do tórax');
    expect(avulsos[0].textContent).toContain('Anexado pela clínica');
  });

  it('o resultado anexado pela clínica fica só com Abrir PDF', () => {
    carregar();

    const avulso = todos('.resultados--avulsos .resultado')[0];
    expect(Array.from(avulso.querySelectorAll('button')).map(b => b.textContent?.trim())).toEqual(['Abrir PDF']);
  });

  it('sem pedidos nem resultados, explica as duas seções vazias', () => {
    carregar([], []);

    expect(todos('.vazio')).toHaveLength(2);
    expect(todos('.vazio')[0].textContent).toContain('Nenhum pedido de exame por enquanto');
  });

  it('conta sem prontuário vê o aviso da recepção, sem o botão de enviar', () => {
    controle.expectOne(`${API}/me/exam-requests`).flush({ detail: 'sem ficha' }, { status: 403, statusText: 'Forbidden' });
    controle.expectOne(`${API}/me/exam-results`);
    fixture.detectChanges();

    expect(raiz().querySelector('.portal-aviso')?.textContent).toContain(MENSAGEM_SEM_PRONTUARIO);
    expect(raiz().querySelector('.exames-enviar')).toBeNull();
  });

  it('falha ao carregar mostra o erro e tenta de novo', () => {
    controle.expectOne(`${API}/me/exam-requests`).flush(null, { status: 500, statusText: 'erro' });
    controle.expectOne(`${API}/me/exam-results`);
    fixture.detectChanges();

    expect(raiz().textContent).toContain('Não foi possível carregar os seus exames.');
    clicar(raiz().querySelector<HTMLElement>('.portal-aviso button'));
    carregar();
    expect(todos('.pedido')).toHaveLength(1);
  });

  it('Enviar resultado de um exame já escolhe o exame e manda o vínculo pelo exam_request_item_id', () => {
    carregar();

    clicar(todos('.pedido__enviar')[1]);
    const select = raiz().querySelector<HTMLSelectElement>('.envio select')!;
    expect(select.selectedOptions[0].textContent).toBe('Ferritina (pedido de 03/11/2026)');
    escolherArquivo(pdf('ferritina.pdf'));
    const titulo = raiz().querySelector<HTMLInputElement>('.envio input[type="text"]')!;
    titulo.value = 'Ferritina de novembro';
    titulo.dispatchEvent(new Event('input'));
    enviar();

    const pedido = controle.expectOne(`${API}/me/exam-results`);
    expect(pedido.request.method).toBe('POST');
    const corpo = pedido.request.body as FormData;
    expect((corpo.get('file') as File).name).toBe('ferritina.pdf');
    expect(corpo.get('titulo')).toBe('Ferritina de novembro');
    expect(corpo.get('exam_request_item_id')).toBe('102');
    pedido.flush(resultado({ id: 9, exam_request_item_id: 102, exame_descricao: 'Ferritina', titulo: 'Ferritina de novembro' }), { status: 201, statusText: 'Created' });
    fixture.detectChanges();

    expect(raiz().querySelector('.envio')).toBeNull();
    expect(raiz().querySelector('.faixa--ok')?.textContent).toContain('Resultado enviado');
    expect(todos('.pedido__exame')[1].querySelector('.estado--sucesso')?.textContent).toContain('Com resultado');
  });

  it('o envio pelo topo é avulso: vai sem exam_request_item_id e aparece em Outros resultados', () => {
    carregar([PEDIDO], []);

    clicar(raiz().querySelector<HTMLElement>('.exames-enviar'));
    expect(raiz().querySelector<HTMLSelectElement>('.envio select')!.value).toBe('');
    escolherArquivo(pdf('usg.pdf'));
    enviar();

    const pedido = controle.expectOne(`${API}/me/exam-results`);
    expect((pedido.request.body as FormData).has('exam_request_item_id')).toBe(false);
    pedido.flush(resultado({ id: 9, nome_original: 'usg.pdf' }), { status: 201, statusText: 'Created' });
    fixture.detectChanges();

    expect(todos('.resultados--avulsos .resultado__nome').map(e => e.textContent)).toEqual(['usg.pdf']);
  });

  it.each([
    ['um arquivo que não é PDF', new File(['oi'], 'foto.jpg', { type: 'image/jpeg' }), 'Escolha um arquivo PDF.'],
    ['um PDF acima de 10 MB', pdf('grande.pdf', 10 * 1024 * 1024 + 1), 'O PDF passa de 10 MB']
  ])('%s é recusado antes de enviar', (_caso, arquivo, mensagem) => {
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.exames-enviar'));
    escolherArquivo(arquivo);
    enviar();

    controle.expectNone(`${API}/me/exam-results`);
    expect(raiz().querySelector('.envio__erro')?.textContent).toContain(mensagem);
  });

  it('enviar sem escolher o arquivo pede o PDF', () => {
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.exames-enviar'));
    enviar();

    controle.expectNone(`${API}/me/exam-results`);
    expect(raiz().querySelector('.envio__erro')?.textContent).toContain('Escolha o PDF do resultado.');
  });

  it.each([
    [400, 'O arquivo enviado não é um PDF.'],
    [413, 'O arquivo passa do limite de 10 MB.']
  ])('o %i do servidor aparece no formulário com o detail, sem fechar', (status, detail) => {
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.exames-enviar'));
    escolherArquivo(pdf());
    enviar();
    controle.expectOne(`${API}/me/exam-results`).flush({ detail }, { status, statusText: 'erro' });
    fixture.detectChanges();

    expect(raiz().querySelector('.envio__erro')?.textContent).toBe(detail);
    expect(raiz().querySelector<HTMLButtonElement>('.envio button[type="submit"]')?.disabled).toBe(false);
  });

  it('Abrir PDF baixa pelo /me autenticado com o nome do resultado', () => {
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.pedido .resultado__abrir'));

    expect(abrir).toHaveBeenCalledTimes(1);
    expect(abrir.mock.calls[0][1]).toBe('resultado-exame-1.pdf');
    const pedido = controle.expectOne(`${API}/me/exam-results/1/arquivo`);
    expect(pedido.request.responseType).toBe('blob');
    pedido.flush(new Blob(['%PDF']));
  });

  it('se o PDF não abre, avisa sem sair da tela', () => {
    abrir.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.pedido .resultado__abrir'));

    expect(raiz().querySelector('.faixa--erro')?.textContent).toContain('não foi encontrado');
    expect(raiz().querySelector<HTMLButtonElement>('.pedido .resultado__abrir')?.disabled).toBe(false);
  });

  describe('exclusão do próprio resultado', () => {
    const AVULSO_MEU = resultado({ id: 3, titulo: 'Glicemia de jejum', nome_original: 'glicemia.pdf' });
    const DE_PEDIDO_ANTIGO = resultado({ id: 4, exam_request_item_id: 999, titulo: 'Exame de pedido antigo' });
    const DA_CLINICA_NO_EXAME = resultado({ id: 5, exam_request_item_id: 102, nome_original: 'ferritina.pdf', enviado_pelo_paciente: false });

    function botoesExcluir(): HTMLElement[] {
      return todos('.resultado__excluir');
    }

    function botaoExcluir(nome: string): HTMLElement | undefined {
      return botoesExcluir().find(botao => botao.getAttribute('aria-label') === `Excluir ${nome}`);
    }

    function modal(): HTMLElement | null {
      return raiz().querySelector<HTMLElement>('[role="alertdialog"]');
    }

    function confirmar(): void {
      clicar(modal()?.querySelector<HTMLElement>('.btn-primary.danger'));
    }

    function pedirExclusaoDoAvulso(): void {
      carregar([PEDIDO], [DO_HEMOGRAMA, AVULSO_MEU]);
      clicar(botaoExcluir('Glicemia de jejum'));
    }

    it('o botão Excluir aparece em todo resultado enviado pelo próprio paciente, avulso ou ligado a exame, e nunca no da clínica', () => {
      carregar([PEDIDO], [DO_HEMOGRAMA, DA_CLINICA, AVULSO_MEU, DE_PEDIDO_ANTIGO, DA_CLINICA_NO_EXAME]);

      expect(botoesExcluir().map(botao => botao.getAttribute('aria-label'))).toEqual([
        'Excluir hemo.pdf',
        'Excluir Glicemia de jejum',
        'Excluir Exame de pedido antigo'
      ]);
      expect(todos('.pedido__exame')[1].querySelector('.resultado__nome')?.textContent).toBe('ferritina.pdf');
      expect(modal()).toBeNull();
    });

    it('excluir o único resultado de um exame o devolve a Aguardando resultado, sem tirar o exame do pedido', () => {
      carregar([PEDIDO], [DO_HEMOGRAMA]);
      clicar(botaoExcluir('hemo.pdf'));

      confirmar();
      controle.expectOne(`${API}/me/exam-results/1`).flush(null, { status: 204, statusText: 'No Content' });
      fixture.detectChanges();

      const hemograma = todos('.pedido__exame')[0];
      expect(hemograma.querySelector('.pedido__descricao')?.textContent).toBe('Hemograma completo');
      expect(hemograma.querySelector('.estado--alerta')?.textContent).toContain('Aguardando resultado');
      expect(hemograma.querySelector('.resultado')).toBeNull();
      expect(raiz().querySelector('.faixa--ok')?.textContent).toContain('Resultado excluído.');
    });

    it('confirmado no modal, exclui e o resultado some da lista sem recarregar a página', () => {
      pedirExclusaoDoAvulso();
      expect(modal()?.textContent).toContain('glicemia.pdf');

      confirmar();
      const pedido = controle.expectOne(`${API}/me/exam-results/3`);
      expect(pedido.request.method).toBe('DELETE');
      pedido.flush(null, { status: 204, statusText: 'No Content' });
      fixture.detectChanges();

      expect(modal()).toBeNull();
      expect(raiz().textContent).not.toContain('Glicemia de jejum');
      expect(raiz().textContent).toContain('hemo.pdf');
      expect(raiz().querySelector('.faixa--ok')?.textContent).toContain('Resultado excluído.');
      controle.expectNone(`${API}/me/exam-results`);
    });

    it('Cancelar fecha o modal sem chamar o servidor', () => {
      pedirExclusaoDoAvulso();

      clicar(modal()?.querySelector<HTMLElement>('.btn-secondary'));

      expect(modal()).toBeNull();
      controle.expectNone(`${API}/me/exam-results/3`);
      expect(raiz().textContent).toContain('Glicemia de jejum');
    });

    it('o 409 mostra o motivo do servidor dentro do modal e tira o botão de excluir', () => {
      pedirExclusaoDoAvulso();

      confirmar();
      controle.expectOne(`${API}/me/exam-results/3`).flush(
        { detail: 'Este resultado foi anexado pela clínica e fica no prontuário.' },
        { status: 409, statusText: 'Conflict' }
      );
      fixture.detectChanges();

      expect(modal()?.querySelector('.modal-aviso')?.textContent).toContain('Este resultado foi anexado pela clínica e fica no prontuário.');
      expect(modal()?.querySelector('.btn-primary.danger')).toBeNull();
      expect(raiz().textContent).toContain('Glicemia de jejum');

      clicar(modal()?.querySelector<HTMLElement>('.btn-secondary'));
      expect(modal()).toBeNull();
    });

    it('outra falha deixa tentar de novo no próprio modal', () => {
      pedirExclusaoDoAvulso();

      confirmar();
      controle.expectOne(`${API}/me/exam-results/3`).flush(null, { status: 500, statusText: 'erro' });
      fixture.detectChanges();
      expect(modal()?.querySelector('.modal-aviso')?.textContent).toContain('Tente novamente');

      confirmar();
      controle.expectOne(`${API}/me/exam-results/3`).flush(null, { status: 204, statusText: 'No Content' });
      fixture.detectChanges();

      expect(modal()).toBeNull();
      expect(raiz().textContent).not.toContain('Glicemia de jejum');
    });

    it('o 404 fecha o modal, avisa e recarrega a lista', () => {
      pedirExclusaoDoAvulso();

      confirmar();
      controle.expectOne(`${API}/me/exam-results/3`).flush({ detail: 'Resultado de exame não encontrado' }, { status: 404, statusText: 'Not Found' });
      fixture.detectChanges();

      expect(modal()).toBeNull();
      carregar([PEDIDO], [DO_HEMOGRAMA]);
      expect(raiz().querySelector('.faixa--erro')?.textContent).toContain('não está mais disponível');
      expect(raiz().textContent).not.toContain('Glicemia de jejum');
    });
  });
});
