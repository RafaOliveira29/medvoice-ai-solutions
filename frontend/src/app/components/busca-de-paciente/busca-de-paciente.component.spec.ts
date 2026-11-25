import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { BuscaDePacienteComponent, PacienteEscolhido } from './busca-de-paciente.component';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const ENCONTRADOS = [
  { id: 9, name: 'Ana Souza' },
  { id: 12, name: 'Ana Lima' },
  { id: 15, name: 'Mariana Rocha' }
];

describe('BuscaDePacienteComponent', () => {
  let fixture: ComponentFixture<BuscaDePacienteComponent>;
  let controle: HttpTestingController;
  let tela: HTMLElement;
  let escolhidos: PacienteEscolhido[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    TestBed.configureTestingModule({ imports: [BuscaDePacienteComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(BuscaDePacienteComponent);
    tela = fixture.nativeElement as HTMLElement;
    escolhidos = [];
    fixture.componentInstance.escolher.subscribe(paciente => escolhidos.push(paciente));
    fixture.detectChanges();
  });

  afterEach(() => {
    controle.verify();
    vi.useRealTimers();
  });

  function campo(): HTMLInputElement {
    return tela.querySelector<HTMLInputElement>('input')!;
  }

  function opcoes(): HTMLElement[] {
    return Array.from(tela.querySelectorAll<HTMLElement>('[role="option"]'));
  }

  function painelAberto(): boolean {
    return !tela.querySelector<HTMLElement>('.busca__painel')!.hidden;
  }

  async function digitar(texto: string): Promise<void> {
    campo().focus();
    campo().value = texto;
    campo().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function esperarABusca(): Promise<void> {
    vi.advanceTimersByTime(300);
    await fixture.whenStable();
  }

  function pedidoDaBusca(): TestRequest {
    return controle.expectOne(req => req.url === `${API}/patients/busca`);
  }

  async function teclar(tecla: string): Promise<KeyboardEvent> {
    const evento = new KeyboardEvent('keydown', { key: tecla, bubbles: true, cancelable: true });
    campo().dispatchEvent(evento);
    await fixture.whenStable();
    return evento;
  }

  async function buscar(texto: string, resultados = ENCONTRADOS): Promise<void> {
    await digitar(texto);
    await esperarABusca();
    pedidoDaBusca().flush({ total: resultados.length, resultados });
    await fixture.whenStable();
  }

  it('é um combobox rotulado "Paciente", ligado à lista e fechado no começo', () => {
    const rotulo = tela.querySelector('label');

    expect(rotulo?.textContent?.trim()).toBe('Paciente');
    expect(rotulo?.getAttribute('for')).toBe(campo().id);
    expect(campo().getAttribute('role')).toBe('combobox');
    expect(campo().getAttribute('aria-autocomplete')).toBe('list');
    expect(campo().getAttribute('aria-controls')).toBe(tela.querySelector('[role="listbox"]')?.id);
    expect(campo().getAttribute('aria-expanded')).toBe('false');
    expect(campo().getAttribute('maxlength')).toBe('100');
    expect(painelAberto()).toBe(false);
  });

  it('só busca a partir de 2 letras e depois de 300 ms parado, com no máximo 8 sugestões', async () => {
    await digitar('a');
    vi.advanceTimersByTime(1000);
    controle.expectNone(req => req.url === `${API}/patients/busca`);

    await digitar('an');
    vi.advanceTimersByTime(299);
    controle.expectNone(req => req.url === `${API}/patients/busca`);
    await esperarABusca();
    const pedido = pedidoDaBusca();

    expect(pedido.request.params.get('termo')).toBe('an');
    expect(pedido.request.params.get('limit')).toBe('8');
    expect(pedido.request.params.get('offset')).toBe('0');
    pedido.flush({ total: 3, resultados: ENCONTRADOS });
    await fixture.whenStable();

    expect(opcoes().map(opcao => opcao.textContent?.trim())).toEqual(['Ana Souza', 'Ana Lima', 'Mariana Rocha']);
    expect(campo().getAttribute('aria-expanded')).toBe('true');
  });

  it('digitar de novo antes da resposta descarta a busca velha', async () => {
    await digitar('an');
    await esperarABusca();
    const velha = pedidoDaBusca();
    await digitar('ana');
    await esperarABusca();
    const nova = pedidoDaBusca();

    expect(velha.cancelled).toBe(true);
    nova.flush({ total: 1, resultados: [ENCONTRADOS[0]] });
    await fixture.whenStable();
    expect(opcoes()).toHaveLength(1);
  });

  it('as setas andam pelas sugestões, marcando a ativa, e o Enter escolhe', async () => {
    await buscar('an');

    expect(campo().getAttribute('aria-activedescendant')).toBeNull();
    expect((await teclar('ArrowDown')).defaultPrevented).toBe(true);
    await teclar('ArrowDown');
    await teclar('ArrowDown');
    await teclar('ArrowDown');

    expect(opcoes().map(opcao => opcao.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true']);
    expect(campo().getAttribute('aria-activedescendant')).toBe(opcoes()[2].id);
    await teclar('ArrowUp');
    expect(campo().getAttribute('aria-activedescendant')).toBe(opcoes()[1].id);

    expect((await teclar('Enter')).defaultPrevented).toBe(true);
    expect(escolhidos).toEqual([{ id: 12, nome: 'Ana Lima' }]);
    expect(campo().value).toBe('');
    expect(painelAberto()).toBe(false);
  });

  it('Enter sem sugestão ativa não escolhe nada nem segura o evento', async () => {
    await buscar('an');

    expect((await teclar('Enter')).defaultPrevented).toBe(false);
    expect(escolhidos).toEqual([]);
  });

  it('o clique escolhe, e apertar o mouse na sugestão não tira o foco do campo', async () => {
    await buscar('an');
    const apertar = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    opcoes()[0].dispatchEvent(apertar);

    expect(apertar.defaultPrevented).toBe(true);
    opcoes()[0].click();
    await fixture.whenStable();
    expect(escolhidos).toEqual([{ id: 9, nome: 'Ana Souza' }]);
  });

  it('Esc fecha a lista sem apagar o texto, e digitar abre de novo', async () => {
    await buscar('an');

    await teclar('Escape');
    expect(painelAberto()).toBe(false);
    expect(campo().value).toBe('an');
    await teclar('ArrowDown');
    expect(painelAberto()).toBe(true);
  });

  it('sair do campo fecha a lista', async () => {
    await buscar('an');

    campo().blur();
    await fixture.whenStable();
    expect(painelAberto()).toBe(false);
  });

  it('avisa enquanto busca, quando não acha ninguém e quando a busca falha', async () => {
    await digitar('zz');
    await esperarABusca();
    const pedido = pedidoDaBusca();

    expect(tela.querySelector('[role="status"]')?.textContent?.trim()).toBe('Buscando pacientes...');
    pedido.flush({ total: 0, resultados: [] });
    await fixture.whenStable();
    expect(tela.querySelector('[role="status"]')?.textContent?.trim()).toBe('Nenhum paciente encontrado.');

    await digitar('zzz');
    await esperarABusca();
    pedidoDaBusca().flush({ detail: 'Erro interno' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(tela.querySelector('[role="status"]')?.textContent?.trim()).toBe('Não foi possível buscar os pacientes. Tente digitar de novo.');
    expect(opcoes()).toHaveLength(0);

    await digitar('ana');
    await esperarABusca();
    pedidoDaBusca().flush({ total: 1, resultados: [ENCONTRADOS[0]] });
    await fixture.whenStable();
    expect(opcoes()).toHaveLength(1);
  });

  it('apagar até ficar com menos de 2 letras fecha a lista', async () => {
    await buscar('an');

    await digitar('a');
    await esperarABusca();
    expect(painelAberto()).toBe(false);
    expect(opcoes()).toHaveLength(0);
  });

  it('o rótulo aparece por padrão e, com rotuloVisivel falso, fica só para o leitor de tela, ainda ligado ao campo', async () => {
    const rotulo = tela.querySelector<HTMLLabelElement>('label')!;
    expect(rotulo.classList).not.toContain('busca__rotulo--oculto');

    fixture.componentRef.setInput('rotuloVisivel', false);
    await fixture.whenStable();

    expect(rotulo.classList).toContain('busca__rotulo--oculto');
    expect(rotulo.textContent).toBe('Paciente');
    expect(rotulo.htmlFor).toBe(campo().id);
    expect(campo().labels?.[0]).toBe(rotulo);
  });
});
