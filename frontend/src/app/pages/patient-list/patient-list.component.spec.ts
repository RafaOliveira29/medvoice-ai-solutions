import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { PatientListComponent } from './patient-list.component';
import { PaginaDePacientes, Patient } from '../../models/patient.model';
import { environment } from '../../../environments/environment';

const URL_DA_LISTA = `${environment.apiUrl}/patients/busca`;

interface ParametrosDaLista {
  termo: string | null;
  limit: string | null;
  offset: string | null;
}

function paciente(id: number, nome = `Paciente ${String(id).padStart(2, '0')}`): Patient {
  return { id, name: nome, email: `p${id}@teste.com`, consultation_count: 0 };
}

function pagina(total: number, offset = 0, quantos = Math.min(20, Math.max(0, total - offset))): PaginaDePacientes {
  return { total, resultados: Array.from({ length: quantos }, (_, indice) => paciente(offset + indice + 1)) };
}

describe('PatientListComponent', () => {
  let fixture: ComponentFixture<PatientListComponent>;
  let controle: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      imports: [PatientListComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PatientListComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    controle.verify();
    vi.useRealTimers();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function pedido(): TestRequest {
    return controle.expectOne(requisicao => requisicao.url === URL_DA_LISTA);
  }

  function responder(corpo: PaginaDePacientes): TestRequest {
    const requisicao = pedido();
    requisicao.flush(corpo);
    fixture.detectChanges();
    return requisicao;
  }

  function parametros(requisicao: TestRequest): ParametrosDaLista {
    const { params } = requisicao.request;
    return { termo: params.get('termo'), limit: params.get('limit'), offset: params.get('offset') };
  }

  function digitar(texto: string): void {
    const campo = tela().querySelector<HTMLInputElement>('.search-box input')!;
    campo.value = texto;
    campo.dispatchEvent(new Event('input'));
  }

  function digitarEEsperar(texto: string): void {
    digitar(texto);
    vi.advanceTimersByTime(400);
    fixture.detectChanges();
  }

  function botao(rotulo: 'Anterior' | 'Próxima'): HTMLButtonElement | null {
    return Array.from(tela().querySelectorAll<HTMLButtonElement>('.mv-paginacao__botao')).find(item => item.textContent?.trim() === rotulo) ?? null;
  }

  function clicar(rotulo: 'Anterior' | 'Próxima'): void {
    botao(rotulo)!.click();
    fixture.detectChanges();
  }

  function resumo(): string | undefined {
    return tela().querySelector('.mv-paginacao__resumo')?.textContent?.trim();
  }

  function nomes(): string[] {
    return Array.from(tela().querySelectorAll('.clinical-table .name')).map(item => item.textContent?.trim() ?? '');
  }

  it('pede a primeira página ao servidor, sem termo, com o limite de 20', () => {
    const requisicao = responder({ total: 2, resultados: [paciente(1, 'Ana Souza'), paciente(2, 'Bruno Lima')] });

    expect(requisicao.request.method).toBe('GET');
    expect(parametros(requisicao)).toEqual({ termo: null, limit: '20', offset: '0' });
    expect(nomes()).toEqual(['Ana Souza', 'Bruno Lima']);
    expect(resumo()).toBe('1–2 de 2 pacientes');
  });

  it('com uma página só, mostra o total sem os botões', () => {
    responder({ total: 1, resultados: [paciente(1, 'Ana Souza')] });

    expect(resumo()).toBe('1 de 1 paciente');
    expect(tela().querySelector('.mv-paginacao__botoes')).toBeNull();
  });

  it('anda pelas páginas com Próxima e Anterior e desabilita as pontas', () => {
    responder(pagina(45));
    expect(resumo()).toBe('1–20 de 45 pacientes');
    expect(botao('Anterior')!.disabled).toBe(true);
    expect(botao('Próxima')!.disabled).toBe(false);

    clicar('Próxima');
    expect(parametros(responder(pagina(45, 20)))).toEqual({ termo: null, limit: '20', offset: '20' });
    expect(resumo()).toBe('21–40 de 45 pacientes');

    clicar('Próxima');
    expect(parametros(responder(pagina(45, 40))).offset).toBe('40');
    expect(resumo()).toBe('41–45 de 45 pacientes');
    expect(nomes()).toHaveLength(5);
    expect(botao('Próxima')!.disabled).toBe(true);

    clicar('Anterior');
    expect(parametros(responder(pagina(45, 20))).offset).toBe('20');
    expect(botao('Anterior')!.disabled).toBe(false);
  });

  function seletorPorPagina(): HTMLSelectElement | null {
    return tela().querySelector<HTMLSelectElement>('.mv-paginacao__por-pagina select');
  }

  function escolherPorPagina(valor: string): void {
    const seletor = seletorPorPagina()!;
    seletor.value = valor;
    seletor.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('com até 10 pacientes não há seletor Por página', () => {
    responder(pagina(10));
    expect(seletorPorPagina()).toBeNull();
  });

  it('o seletor Por página aparece com mais de 10 pacientes, com 10, 20, 50 e 100 e o 20 escolhido', () => {
    responder(pagina(11));
    const seletor = seletorPorPagina()!;
    expect(Array.from(seletor.options).map(opcao => opcao.textContent?.trim())).toEqual(['10', '20', '50', '100']);
    expect(seletor.value).toBe('20');
    expect(tela().querySelector('.mv-paginacao__por-pagina span')?.textContent?.trim()).toBe('Por página');
  });

  it('trocar o tamanho volta para a primeira página e mantém o termo', () => {
    responder(pagina(200));
    digitarEEsperar('ana');
    responder(pagina(120));
    clicar('Próxima');
    expect(parametros(responder(pagina(120, 20))).offset).toBe('20');

    escolherPorPagina('50');

    const requisicao = responder(pagina(120, 0, 50));
    expect(parametros(requisicao)).toEqual({ termo: 'ana', limit: '50', offset: '0' });
    expect(resumo()).toBe('1–50 de 120 pacientes');
    expect(botao('Anterior')?.disabled).toBe(true);
  });

  it('as páginas seguintes andam no tamanho escolhido, e os botões somem quando tudo cabe numa página', () => {
    responder(pagina(25));
    escolherPorPagina('10');
    responder(pagina(25, 0, 10));

    clicar('Próxima');
    expect(parametros(responder(pagina(25, 10, 10)))).toEqual({ termo: null, limit: '10', offset: '10' });
    clicar('Próxima');
    responder(pagina(25, 20, 5));
    expect(resumo()).toBe('21–25 de 25 pacientes');
    expect(botao('Próxima')?.disabled).toBe(true);

    escolherPorPagina('50');
    responder(pagina(25, 0, 25));
    expect(botao('Próxima')).toBeNull();
  });

  it('escolher o mesmo tamanho não pede de novo', () => {
    responder(pagina(30));
    escolherPorPagina('20');

    controle.expectNone(() => true);
  });

  it('com 10 por página, a página que deixou de existir volta para a última de 10 em 10', () => {
    responder(pagina(40));
    escolherPorPagina('10');
    responder(pagina(40, 0, 10));
    clicar('Próxima');
    responder(pagina(40, 10, 10));
    clicar('Próxima');

    responder({ total: 15, resultados: [] });

    expect(parametros(responder(pagina(15, 10, 5)))).toEqual({ termo: null, limit: '10', offset: '10' });
  });

  it('busca o nome no servidor só depois da pausa na digitação, sem os espaços das pontas', () => {
    responder(pagina(3));

    digitar('  hel ');
    vi.advanceTimersByTime(399);
    controle.expectNone(URL_DA_LISTA);
    vi.advanceTimersByTime(1);
    fixture.detectChanges();

    expect(parametros(responder({ total: 1, resultados: [paciente(7, 'Helena Prado')] }))).toEqual({ termo: 'hel', limit: '20', offset: '0' });
    expect(nomes()).toEqual(['Helena Prado']);
  });

  it('termo novo volta para a primeira página', () => {
    responder(pagina(45));
    clicar('Próxima');
    responder(pagina(45, 20));

    digitarEEsperar('ana');

    expect(parametros(responder(pagina(25)))).toEqual({ termo: 'ana', limit: '20', offset: '0' });
    expect(resumo()).toBe('1–20 de 25 pacientes');
    expect(botao('Anterior')!.disabled).toBe(true);
  });

  it('as páginas de uma busca levam o termo junto', () => {
    responder(pagina(45));
    digitarEEsperar('ana');
    responder(pagina(25));

    clicar('Próxima');

    expect(parametros(responder(pagina(25, 20)))).toEqual({ termo: 'ana', limit: '20', offset: '20' });
  });

  it('apagar o termo traz a lista inteira de volta, da primeira página', () => {
    responder(pagina(45));
    digitarEEsperar('ana');
    responder(pagina(25));
    clicar('Próxima');
    responder(pagina(25, 20));

    digitarEEsperar('');

    expect(parametros(responder(pagina(45)))).toEqual({ termo: null, limit: '20', offset: '0' });
  });

  it('digitar e voltar ao mesmo termo dentro da pausa não pede de novo nem sai da página', () => {
    responder(pagina(45));
    clicar('Próxima');
    responder(pagina(45, 20));

    digitar('an');
    digitarEEsperar('   ');

    controle.expectNone(URL_DA_LISTA);
    expect(resumo()).toBe('21–40 de 45 pacientes');
  });

  it('a resposta de uma busca antiga é descartada quando outra começa', () => {
    responder(pagina(45));
    digitarEEsperar('an');
    const antiga = pedido();

    digitarEEsperar('ana');

    expect(antiga.cancelled).toBe(true);
    expect(parametros(responder({ total: 1, resultados: [paciente(3, 'Ana Souza')] })).termo).toBe('ana');
    expect(nomes()).toEqual(['Ana Souza']);
  });

  it('a falha mostra o erro e Tentar novamente repete o mesmo termo e a mesma página', () => {
    responder(pagina(45));
    digitarEEsperar('ana');
    responder(pagina(25));
    clicar('Próxima');
    pedido().flush({ detail: 'erro' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(tela().querySelector('.error-state')).not.toBeNull();
    expect(tela().querySelector('.mv-paginacao')).toBeNull();

    tela().querySelector<HTMLButtonElement>('.error-state button')!.click();
    fixture.detectChanges();

    expect(parametros(responder(pagina(25, 20)))).toEqual({ termo: 'ana', limit: '20', offset: '20' });
    expect(tela().querySelector('.error-state')).toBeNull();
    expect(resumo()).toBe('21–25 de 25 pacientes');
  });

  it('sem cadastro, convida a cadastrar o primeiro paciente', () => {
    responder({ total: 0, resultados: [] });

    expect(tela().querySelector('.empty-state')?.textContent).toContain('Seu cadastro de pacientes está vazio.');
    expect(tela().querySelector('.empty-state a[href="/patients/new"]')).not.toBeNull();
    expect(tela().querySelector('.mv-paginacao')).toBeNull();
  });

  it('busca sem resultado diz o termo e não convida a cadastrar', () => {
    responder(pagina(3));
    digitarEEsperar('zz');

    responder({ total: 0, resultados: [] });

    expect(tela().querySelector('.empty-state')?.textContent).toContain('Não encontramos pacientes com "zz" no nome.');
    expect(tela().querySelector('.empty-state a')).toBeNull();
  });

  it('a página que deixou de existir volta para a última que ainda existe', () => {
    responder(pagina(45));
    clicar('Próxima');
    responder(pagina(45, 20));
    clicar('Próxima');

    responder({ total: 30, resultados: [] });

    expect(parametros(responder(pagina(30, 20))).offset).toBe('20');
    expect(resumo()).toBe('21–30 de 30 pacientes');
  });

  it('o termo não vai para a URL da tela', () => {
    const router = TestBed.inject(Router);
    const navegar = vi.spyOn(router, 'navigate');
    const navegarPorUrl = vi.spyOn(router, 'navigateByUrl');
    responder(pagina(45));

    digitarEEsperar('helena');
    responder(pagina(25));
    clicar('Próxima');
    responder(pagina(25, 20));

    expect(navegar).not.toHaveBeenCalled();
    expect(navegarPorUrl).not.toHaveBeenCalled();
    expect(router.url).not.toContain('helena');
    expect(window.location.href).not.toContain('helena');
  });

  it('segue a ordem título, Novo Paciente e busca, com o cabeçalho só com o título', () => {
    responder(pagina(3));

    const cabecalho = tela().querySelector('.mv-cabecalho-pagina');
    const novo = tela().querySelector('.mv-acao-pagina a[href="/patients/new"]');
    const busca = tela().querySelector('.search-box');

    expect(cabecalho?.querySelector('a, input')).toBeNull();
    expect(novo?.textContent?.trim()).toBe('Novo Paciente');
    expect(seguido(cabecalho, novo)).toBe(true);
    expect(seguido(novo, busca)).toBe(true);
    expect(busca?.closest('.mv-acao-pagina, .mv-cabecalho-pagina')).toBeNull();
  });

  it('o campo não aceita termo maior que o do servidor', () => {
    responder(pagina(3));

    expect(tela().querySelector('.search-box input')!.getAttribute('maxlength')).toBe('100');
  });

  it('Enter na linha focada abre o perfil do paciente, como o clique', () => {
    responder({ total: 1, resultados: [paciente(7, 'Ana Souza')] });
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const linha = tela().querySelector<HTMLElement>('.clickable-row')!;

    expect(linha.tabIndex).toBe(0);
    linha.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(navegar).toHaveBeenCalledWith(['/patients', 7]);
  });

  it('a linha leva os rótulos do cartão do celular, com consulta no singular', () => {
    responder({ total: 2, resultados: [{ ...paciente(1), consultation_count: 1 }, { ...paciente(2), consultation_count: 3 }] });
    const rotulos = Array.from(tela().querySelectorAll('.consultation-count')).map(item => item.getAttribute('data-label'));

    expect(rotulos).toEqual(['consulta', 'consultas']);
    expect(tela().querySelector('.date')?.getAttribute('data-label')).toBe('última');
  });
});

describe('PatientListComponent como administrador', () => {
  let fixture: ComponentFixture<PatientListComponent>;
  let controle: HttpTestingController;

  beforeEach(async () => {
    const usuario = { id: 9, name: 'Ana Gestora', email: 'gestora@medvoice.local', role: 'administrador', specialty: null, patient_id: null };
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario }));
    TestBed.configureTestingModule({
      imports: [PatientListComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PatientListComponent);
    await fixture.whenStable();
    controle.expectOne(req => req.url.endsWith('/patients/busca')).flush(pagina(2));
    await fixture.whenStable();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  it('o subtítulo fala só do cadastro, sem prontuário nem histórico clínico', () => {
    const subtitulo = tela().querySelector('.mv-cabecalho-pagina__subtitulo')?.textContent ?? '';

    expect(subtitulo).toBe('Cadastro dos pacientes: dados pessoais e de contato.');
    expect(subtitulo).not.toMatch(/prontuário|consulta|clínico/i);
  });

  it('a tabela não tem as colunas de consultas nem a contagem nas linhas', () => {
    const cabecalhos = Array.from(tela().querySelectorAll('th')).map(th => th.textContent?.trim());

    expect(cabecalhos).toEqual(['Paciente', 'Idade', 'Sexo', '']);
    expect(tela().querySelector('.consultation-count')).toBeNull();
    expect(tela().querySelector('.date')).toBeNull();
    expect(tela().querySelectorAll('.clickable-row').length).toBe(2);
  });
});

function seguido(antes: Element | null, depois: Element | null): boolean {
  return !!antes && !!depois && (antes.compareDocumentPosition(depois) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}
