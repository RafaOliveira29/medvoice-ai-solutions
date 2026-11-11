import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ExamResultService } from './exam-result.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { UsuarioSessao } from '../models/auth.model';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

const MEDICA: UsuarioSessao = {
  id: 1,
  name: 'Helena Martins',
  email: 'medica@medvoice.local',
  role: 'medico',
  specialty: 'clinica_geral',
  patient_id: null
};

describe('ExamResultService', () => {
  let token: string;
  let servico: ExamResultService;
  let controle: HttpTestingController;

  beforeEach(() => {
    token = crypto.randomUUID();
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: token, usuario: MEDICA }));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    servico = TestBed.inject(ExamResultService);
    controle = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  it('baixa o PDF como blob e com o Bearer da sessão, sem cair no 401', () => {
    const recebidos: Blob[] = [];
    servico.arquivo(4).subscribe(blob => recebidos.push(blob));

    const pedido = controle.expectOne(`${API}/exam-results/4/arquivo`);
    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.responseType).toBe('blob');
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    pedido.flush(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));

    expect(recebidos[0].type).toBe('application/pdf');
  });

  it('anexa pelo multipart na ficha do paciente', () => {
    const pdf = new File(['%PDF-1.4'], 'glicemia.pdf', { type: 'application/pdf' });
    servico.anexar(5, { arquivo: pdf, titulo: 'Glicemia', examRequestItemId: 2 }).subscribe();

    const pedido = controle.expectOne(`${API}/patients/5/exam-results`);
    expect(pedido.request.method).toBe('POST');
    const corpo = pedido.request.body as FormData;
    expect((corpo.get('file') as File).name).toBe('glicemia.pdf');
    expect(corpo.get('titulo')).toBe('Glicemia');
    expect(corpo.get('exam_request_item_id')).toBe('2');
    pedido.flush({});
  });

  it('lista os resultados do paciente e exclui pelo id', () => {
    servico.doPaciente(5).subscribe();
    controle.expectOne(`${API}/patients/5/exam-results`).flush([]);

    servico.excluir(8).subscribe();
    const exclusao = controle.expectOne(`${API}/exam-results/8`);
    expect(exclusao.request.method).toBe('DELETE');
    exclusao.flush(null, { status: 204, statusText: 'No Content' });
  });
});
