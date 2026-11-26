import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Observable, map, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { ExamesDoPacienteComponent } from './exames-do-paciente.component';
import { AbrirPdfService } from '../../services/abrir-pdf.service';
import { ExamRequest, ExamResult } from '../../models/exam.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const PEDIDO: ExamRequest = {
  id: 10,
  paciente_id: 5,
  medico_id: 1,
  medico_nome: 'Helena Martins',
  medico_crm: '123456-SP',
  consultation_id: null,
  data: '2026-11-03T13:00:00Z',
  indicacao_clinica: 'Investigar anemia',
  exames: [
    { id: 101, descricao: 'Hemograma completo' },
    { id: 102, descricao: 'Ferritina' }
  ]
};

function resultado(campos: Partial<ExamResult>): ExamResult {
  return {
    id: 1,
    paciente_id: 5,
    exam_request_item_id: null,
    exame_descricao: null,
    titulo: null,
    nome_original: 'resultado.pdf',
    tamanho_bytes: 150 * 1024,
    enviado_pelo_paciente: false,
    enviado_por_nome: 'Helena Martins',
    enviado_por_mim: true,
    data: '2026-11-05T13:00:00Z',
    tem_texto: true,
    ...campos
  };
}

const DO_HEMOGRAMA = resultado({ id: 1, exam_request_item_id: 101, exame_descricao: 'Hemograma completo', nome_original: 'hemo.pdf' });
const DO_PACIENTE = resultado({
  id: 2,
  titulo: 'Raio X do tórax',
  enviado_pelo_paciente: true,
  enviado_por_nome: 'Maria Conceição',
  enviado_por_mim: false,
  tem_texto: false
});

describe('ExamesDoPacienteComponent', () => {
  let fixture: ComponentFixture<ExamesDoPacienteComponent>;
  let controle: HttpTestingController;
  let abrir: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({
      access_token: crypto.randomUUID(),
      usuario: { id: 1, name: 'Helena Martins', email: 'medica@medvoice.local', role: 'medico', specialty: 'clinica_geral', patient_id: null }
    }));
    abrir = vi.fn((arquivo: Observable<Blob>) => arquivo.pipe(map(() => undefined)));
    TestBed.configureTestingModule({
      imports: [ExamesDoPacienteComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: AbrirPdfService, useValue: { abrir } }]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ExamesDoPacienteComponent);
    fixture.componentRef.setInput('pacienteId', 5);
    fixture.detectChanges();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function carregar(pedidos: ExamRequest[] = [PEDIDO], resultados: ExamResult[] = [DO_HEMOGRAMA, DO_PACIENTE]): void {
    controle.expectOne(`${API}/patients/5/exam-requests`).flush(pedidos);
    controle.expectOne(`${API}/patients/5/exam-results`).flush(resultados);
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

  it('mostra o pedido com médico, CRM, indicação e o estado de cada exame', () => {
    carregar();

    const pedido = raiz().querySelector('.pedido')!;
    expect(pedido.textContent).toContain('Pedido de 03/11/2026');
    expect(pedido.textContent).toContain('Helena Martins · CRM 123456-SP');
    expect(pedido.textContent).toContain('Investigar anemia');
    const exames = todos('.pedido__exame');
    expect(exames.map(e => e.querySelector('.pedido__descricao')?.textContent)).toEqual(['Hemograma completo', 'Ferritina']);
    expect(exames[0].querySelector('.estado')?.textContent).toContain('Resultado anexado');
    expect(exames[0].querySelector('.resultado__nome')?.textContent).toBe('hemo.pdf');
    expect(exames[1].querySelector('.estado')?.textContent).toContain('Aguardando resultado');
    expect(exames[1].querySelector('.resultado')).toBeNull();
  });

  it('Novo pedido leva ao receituário; todo pedido abre para ver e imprimir, do próprio médico ou de outro', () => {
    carregar([PEDIDO, { ...PEDIDO, id: 11, medico_id: 4, medico_nome: 'Paulo Lima', medico_crm: null }], []);

    expect(raiz().querySelector('.exames__novo-pedido')?.getAttribute('href')).toBe('/patients/5/prescriptions/new');
    const links = todos('.pedido__abrir');
    expect(links.map(l => l.textContent)).toEqual(['Ver e imprimir', 'Ver e imprimir']);
    expect(links.map(l => l.getAttribute('href'))).toEqual(['/patients/5/exam-requests/10/edit', '/patients/5/exam-requests/11/edit']);
    expect(todos('.pedido__medico')[1].textContent).toBe('Paulo Lima');
  });

  it('o resultado sem pedido fica na própria seção, com a origem e o aviso de PDF sem texto', () => {
    carregar();

    const avulsos = todos('.resultados--avulsos .resultado');
    expect(avulsos).toHaveLength(1);
    expect(avulsos[0].textContent).toContain('Raio X do tórax');
    expect(avulsos[0].textContent).toContain('Enviado pelo paciente');
    expect(avulsos[0].textContent).toContain('não aparece na busca');
  });

  it('o resultado de um exame que não está mais na lista de pedidos vai para os sem pedido', () => {
    carregar([], [DO_HEMOGRAMA]);

    expect(todos('.resultados--avulsos .resultado__nome').map(e => e.textContent)).toEqual(['Hemograma completo']);
  });

  it('Excluir aparece no resultado que o médico anexou e no enviado pelo paciente, nunca no anexado por outro médico', () => {
    const DE_OUTRO_MEDICO = resultado({ id: 3, titulo: 'Ecocardiograma', enviado_por_nome: 'Renata Alves', enviado_por_mim: false });
    const DO_PACIENTE_NO_EXAME = resultado({
      id: 4,
      exam_request_item_id: 102,
      nome_original: 'ferritina.pdf',
      enviado_pelo_paciente: true,
      enviado_por_nome: 'Maria Conceição',
      enviado_por_mim: false
    });
    const DE_OUTRO_NO_EXAME = resultado({ id: 5, exam_request_item_id: 102, nome_original: 'ferritina-outro.pdf', enviado_por_nome: 'Renata Alves', enviado_por_mim: false });
    carregar([PEDIDO], [DO_HEMOGRAMA, DO_PACIENTE, DE_OUTRO_MEDICO, DO_PACIENTE_NO_EXAME, DE_OUTRO_NO_EXAME]);

    expect(todos('.resultado__excluir').map(botao => botao.getAttribute('aria-label'))).toEqual([
      'Excluir hemo.pdf',
      'Excluir ferritina.pdf',
      'Excluir Raio X do tórax'
    ]);
    expect(todos('.resultado__nome').map(nome => nome.textContent)).toContain('ferritina-outro.pdf');
    expect(todos('.resultado__nome').map(nome => nome.textContent)).toContain('Ecocardiograma');
  });

  it('sem pedidos nem resultados, explica as duas seções vazias', () => {
    carregar([], []);

    expect(todos('.exames__vazio').map(e => e.textContent)).toEqual([
      'Nenhum pedido de exame para este paciente.',
      'Nenhum resultado anexado fora de um pedido.'
    ]);
  });

  it('falha ao carregar mostra o erro e tenta de novo', () => {
    controle.expectOne(`${API}/patients/5/exam-requests`).flush(null, { status: 500, statusText: 'erro' });
    controle.expectOne(`${API}/patients/5/exam-results`);
    fixture.detectChanges();

    expect(raiz().textContent).toContain('Não foi possível carregar os exames.');
    clicar(raiz().querySelector<HTMLElement>('.exames__estado button'));
    carregar();
    expect(todos('.pedido')).toHaveLength(1);
  });

  it('Abrir PDF baixa pelo serviço autenticado com o nome do resultado', () => {
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.pedido .resultado__abrir'));

    expect(abrir).toHaveBeenCalledTimes(1);
    expect(abrir.mock.calls[0][1]).toBe('resultado-exame-1.pdf');
    controle.expectOne(`${API}/exam-results/1/arquivo`).flush(new Blob(['%PDF']));
  });

  it('se o PDF não abre, avisa sem sair da tela', () => {
    abrir.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.pedido .resultado__abrir'));

    expect(raiz().querySelector('.exames__aviso')?.textContent).toContain('não foi encontrado');
    expect(raiz().querySelector<HTMLButtonElement>('.pedido .resultado__abrir')?.disabled).toBe(false);
  });

  it('Anexar no exame já escolhe o exame e envia o multipart; o resultado entra na lista', () => {
    carregar();

    clicar(todos('.pedido__anexar')[1]);
    const opcao = raiz().querySelector<HTMLSelectElement>('.envio select')!;
    expect(opcao.value).toBe('102');
    expect(Array.from(opcao.options).map(o => o.text)).toContain('Ferritina (pedido de 03/11/2026)');

    escolherArquivo(new File(['%PDF-1.4'], 'ferritina.pdf', { type: 'application/pdf' }));
    enviar();

    const pedido = controle.expectOne(`${API}/patients/5/exam-results`);
    expect(pedido.request.method).toBe('POST');
    const corpo = pedido.request.body as FormData;
    expect(corpo.get('exam_request_item_id')).toBe('102');
    pedido.flush(resultado({ id: 3, exam_request_item_id: 102, nome_original: 'ferritina.pdf' }));
    fixture.detectChanges();

    expect(raiz().querySelector('.envio')).toBeNull();
    expect(raiz().querySelector('[role="status"]')?.textContent).toContain('Resultado anexado.');
    expect(todos('.pedido__exame')[1].querySelector('.estado')?.textContent).toContain('Resultado anexado');
  });

  it('recusa no front o que não é PDF ou passa de 10 MB, sem chamar o servidor', () => {
    carregar();
    clicar(raiz().querySelector<HTMLElement>('.exames__topo .exames__botao'));

    enviar();
    expect(raiz().querySelector('.envio__erro')?.textContent).toContain('Escolha o PDF do resultado.');

    escolherArquivo(new File(['oi'], 'foto.png', { type: 'image/png' }));
    expect(raiz().querySelector('.envio__erro')?.textContent).toContain('Escolha um arquivo PDF.');
    enviar();

    const grande = new File(['%PDF'], 'grande.pdf', { type: 'application/pdf' });
    Object.defineProperty(grande, 'size', { value: 10 * 1024 * 1024 + 1 });
    escolherArquivo(grande);
    enviar();
    expect(raiz().querySelector('.envio__erro')?.textContent).toContain('passa de 10 MB');
    controle.expectNone(`${API}/patients/5/exam-results`);
  });

  it('o 400 do servidor aparece no formulário, que fica aberto', () => {
    carregar();
    clicar(raiz().querySelector<HTMLElement>('.exames__topo .exames__botao'));
    escolherArquivo(new File(['x'], 'falso.pdf', { type: 'application/pdf' }));
    enviar();

    const pedido = controle.expectOne(`${API}/patients/5/exam-results`);
    expect((pedido.request.body as FormData).has('exam_request_item_id')).toBe(false);
    pedido.flush({ detail: 'O arquivo não é um PDF válido' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();

    expect(raiz().querySelector('.envio__erro')?.textContent).toContain('O arquivo não é um PDF válido');
    expect(raiz().querySelector<HTMLButtonElement>('.envio button[type="submit"]')?.disabled).toBe(false);
  });

  it('excluir pede confirmação, apaga e tira da lista', () => {
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.resultado__excluir'));
    expect(raiz().querySelector('[role="alertdialog"]')?.textContent).toContain('hemo.pdf');
    clicar(raiz().querySelector<HTMLElement>('.modal-actions .btn-primary.danger'));

    const pedido = controle.expectOne(`${API}/exam-results/1`);
    expect(pedido.request.method).toBe('DELETE');
    pedido.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();

    expect(raiz().querySelector('[role="alertdialog"]')).toBeNull();
    expect(todos('.pedido__exame')[0].querySelector('.estado')?.textContent).toContain('Aguardando resultado');
  });

  it('o 404 na exclusão fecha a confirmação, avisa e recarrega a lista', () => {
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.resultado__excluir'));
    clicar(raiz().querySelector<HTMLElement>('.modal-actions .btn-primary.danger'));
    controle.expectOne(`${API}/exam-results/1`).flush({ detail: 'Resultado de exame não encontrado' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(raiz().querySelector('[role="alertdialog"]')).toBeNull();
    expect(raiz().querySelector('.exames__aviso')?.textContent).toContain('A lista foi atualizada');
    carregar([PEDIDO], [DO_PACIENTE]);
  });

  it('erro de rede na exclusão mantém a confirmação aberta para tentar de novo', () => {
    carregar();

    clicar(raiz().querySelector<HTMLElement>('.resultado__excluir'));
    clicar(raiz().querySelector<HTMLElement>('.modal-actions .btn-primary.danger'));
    controle.expectOne(`${API}/exam-results/1`).error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(raiz().querySelector('[role="alertdialog"] .modal-aviso')?.textContent).toContain('Tente novamente');
  });
});
