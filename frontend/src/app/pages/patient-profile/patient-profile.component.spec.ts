import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, UrlTree, convertToParamMap, provideRouter } from '@angular/router';
import { PatientProfileComponent } from './patient-profile.component';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const RESUMO = { agendado: 2, confirmado: 1, realizado: 6, faltou: 3, cancelado: 4 };

function rotaFalsa(query: Record<string, string>): Partial<ActivatedRoute> {
  return { snapshot: { paramMap: convertToParamMap({ id: '5' }), queryParamMap: convertToParamMap(query) } as ActivatedRoute['snapshot'] };
}

describe('PatientProfileComponent — excluir', () => {
  let fixture: ComponentFixture<PatientProfileComponent>;
  let controle: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PatientProfileComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: rotaFalsa({}) }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PatientProfileComponent);
    fixture.detectChanges();
    controle.expectOne(`${API}/patients/5`).flush({ id: 5, name: 'Maria Conceição' });
    controle.expectOne(`${API}/patients/5/consultations`).flush([]);
    controle.expectOne(`${API}/patients/5/prescriptions`).flush([]);
    fixture.detectChanges();
    controle.expectOne(req => req.url === `${API}/appointments/resumo`).flush(RESUMO);
    fixture.detectChanges();
  });

  afterEach(() => controle.verify());

  function elemento<T extends HTMLElement>(seletor: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(seletor);
  }

  function clicar(seletor: string): void {
    elemento<HTMLButtonElement>(seletor)?.click();
    fixture.detectChanges();
  }

  function modal(): string {
    return elemento('.modal-card')?.textContent ?? '';
  }

  function excluir(): ReturnType<HttpTestingController['expectOne']> {
    clicar('.perfil-acoes .perfil-acao-excluir');
    clicar('.modal-actions .btn-primary.danger');
    const pedido = controle.expectOne(`${API}/patients/5`);
    expect(pedido.request.method).toBe('DELETE');
    return pedido;
  }

  it('mostra os contadores da agenda do paciente logo abaixo do cabeçalho, antes da grade', () => {
    const resumo = elemento('app-resumo-da-agenda');
    const links = Array.from(resumo?.querySelectorAll<HTMLAnchorElement>('a.resumo__contador') ?? []);

    expect(resumo?.previousElementSibling?.classList.contains('perfil-cabecalho')).toBe(true);
    expect(resumo?.nextElementSibling?.classList.contains('profile-area')).toBe(true);
    expect(links.map(link => [link.querySelector('.resumo__numero')?.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['6', '/agenda?paciente=5&status=realizado'],
      ['3', '/agenda?paciente=5&status=faltou'],
      ['2', '/agenda?paciente=5&status=agendado'],
      ['1', '/agenda?paciente=5&status=confirmado'],
      ['4', '/agenda?paciente=5&status=cancelado']
    ]);
  });

  it('o cabeçalho de ações tem a entrada da importação de laudo', () => {
    const navegar = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const botao = elemento<HTMLButtonElement>('.perfil-acoes .perfil-acao-importar');
    expect(botao?.textContent).toContain('Importar Laudo');
    botao?.click();

    expect(router.serializeUrl(navegar.mock.calls[0][0] as UrlTree)).toBe('/patients/5/consultations/import');
  });

  it('sem histórico (204), exclui e volta para a lista', () => {
    excluir().flush(null, { status: 204, statusText: 'No Content' });

    expect(router.navigate).toHaveBeenCalledWith(['/patients']);
  });

  it('com histórico (409), o modal fica aberto com a explicação do servidor e sem o botão de excluir', () => {
    const alerta = vi.spyOn(window, 'alert').mockImplementation(() => undefined);

    excluir().flush({ detail: 'Paciente com histórico clínico não pode ser excluído' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(modal()).toContain('Não é possível excluir');
    expect(elemento('.modal-aviso')?.textContent).toContain('Paciente com histórico clínico não pode ser excluído');
    expect(modal()).toContain('continua guardado no prontuário');
    expect(elemento('.modal-actions .btn-primary.danger')).toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(alerta).not.toHaveBeenCalled();

    clicar('.modal-actions .btn-secondary');
    expect(elemento('.modal-card')).toBeNull();
  });

  it('sem conexão, avisa no modal e deixa tentar de novo', () => {
    excluir().error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(elemento('.modal-aviso')?.textContent).toContain('Não foi possível conectar ao servidor');
    expect(elemento('.modal-actions .btn-primary.danger')).not.toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();

    clicar('.modal-actions .btn-primary.danger');
    controle.expectOne(`${API}/patients/5`).flush(null, { status: 204, statusText: 'No Content' });
    expect(router.navigate).toHaveBeenCalledWith(['/patients']);
  });

  it('abrir o modal de novo começa limpo, sem o aviso anterior', () => {
    excluir().flush({ detail: 'Paciente com histórico clínico não pode ser excluído' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    clicar('.modal-actions .btn-secondary');

    clicar('.perfil-acoes .perfil-acao-excluir');

    expect(elemento('.modal-aviso')).toBeNull();
    expect(elemento('.modal-actions .btn-primary.danger')).not.toBeNull();
  });
});

describe('PatientProfileComponent — abas', () => {
  let fixture: ComponentFixture<PatientProfileComponent>;
  let controle: HttpTestingController;
  let router: Router;

  function montar(query: Record<string, string> = {}): void {
    TestBed.configureTestingModule({
      imports: [PatientProfileComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: rotaFalsa(query) }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PatientProfileComponent);
    fixture.detectChanges();
    controle.expectOne(`${API}/patients/5`).flush({ id: 5, name: 'Maria Conceição' });
    controle.expectOne(`${API}/patients/5/consultations`).flush([]);
    controle.expectOne(`${API}/patients/5/prescriptions`).flush([]);
    fixture.detectChanges();
    controle.expectOne(req => req.url === `${API}/appointments/resumo`).flush(RESUMO);
    fixture.detectChanges();
  }

  afterEach(() => controle.verify());

  function raiz(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function abas(): HTMLButtonElement[] {
    return Array.from(raiz().querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  }

  function selecionada(): string {
    return abas().find(aba => aba.getAttribute('aria-selected') === 'true')?.textContent?.trim() ?? '';
  }

  it('abre no histórico, com as três abas e só o painel do histórico', () => {
    montar();

    expect(abas().map(aba => aba.textContent?.trim())).toEqual(['Histórico clínico', 'Receituário', 'Exames']);
    expect(selecionada()).toBe('Histórico clínico');
    expect(abas().map(aba => aba.tabIndex)).toEqual([0, -1, -1]);
    expect(raiz().querySelector('#painel-historico')).not.toBeNull();
    expect(raiz().querySelector('#painel-receituario')).toBeNull();
    expect(raiz().querySelector('app-exames-do-paciente')).toBeNull();
  });

  it('?aba=exames abre direto nos exames e carrega pedidos e resultados', () => {
    montar({ aba: 'exames' });

    expect(selecionada()).toBe('Exames');
    expect(raiz().querySelector('#painel-exames')?.getAttribute('aria-labelledby')).toBe('aba-exames');
    controle.expectOne(`${API}/patients/5/exam-requests`).flush([]);
    controle.expectOne(`${API}/patients/5/exam-results`).flush([]);
  });

  it('?aba desconhecida cai no histórico', () => {
    montar({ aba: 'qualquer' });

    expect(selecionada()).toBe('Histórico clínico');
  });

  it('o clique troca o painel e grava a aba na URL sem empilhar histórico', () => {
    montar();

    abas()[1].click();
    fixture.detectChanges();

    expect(selecionada()).toBe('Receituário');
    expect(raiz().querySelector('#painel-receituario')?.textContent).toContain('Receituário');
    expect(router.navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { aba: 'receituario' }, replaceUrl: true }));
  });

  it('as setas, Home e End andam pelas abas e levam o foco', () => {
    montar();
    const lista = raiz().querySelector<HTMLElement>('[role="tablist"]')!;
    const teclar = (key: string) => {
      lista.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };

    teclar('ArrowLeft');
    expect(selecionada()).toBe('Exames');
    expect(document.activeElement?.id).toBe('aba-exames');
    controle.expectOne(`${API}/patients/5/exam-requests`).flush([]);
    controle.expectOne(`${API}/patients/5/exam-results`).flush([]);

    teclar('Home');
    expect(selecionada()).toBe('Histórico clínico');
    teclar('ArrowRight');
    expect(selecionada()).toBe('Receituário');
    teclar('Enter');
    expect(selecionada()).toBe('Receituário');
  });
});
