import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { MeService, semProntuario } from './me.service';
import { AuthService } from './auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { MeuCadastro, MeuPedidoDeExame, MeuResultadoDeExame, MinhaConsulta } from '../models/me.model';
import { UsuarioSessao } from '../models/auth.model';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

const PACIENTE: UsuarioSessao = {
  id: 12,
  name: 'Maria Conceição',
  email: 'maria@exemplo.test',
  role: 'paciente',
  specialty: null,
  patient_id: 5
};

const CADASTRO: MeuCadastro = {
  name: 'Maria Conceição',
  email: 'maria@exemplo.test',
  age: 34,
  gender: 'Feminino',
  phone: '19988887777',
  observations: null
};

describe('MeService com o interceptor de sessão', () => {
  let service: MeService;
  let controle: HttpTestingController;
  let router: Router;
  let token: string;

  beforeEach(() => {
    token = crypto.randomUUID();
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: token, usuario: PACIENTE }));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    service = TestBed.inject(MeService);
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  it('lê o próprio cadastro em /me/patient, sem id na URL, com a sessão do paciente', () => {
    let recebido: MeuCadastro | undefined;

    service.meuCadastro().subscribe(cadastro => (recebido = cadastro));
    const pedido = controle.expectOne(`${API}/me/patient`);
    pedido.flush(CADASTRO);

    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(recebido).toEqual(CADASTRO);
  });

  it('atualiza só os campos enviados com um PUT em /me/patient', () => {
    let recebido: MeuCadastro | undefined;

    service.atualizarCadastro({ phone: '19977776666' }).subscribe(cadastro => (recebido = cadastro));
    const pedido = controle.expectOne(`${API}/me/patient`);
    pedido.flush({ ...CADASTRO, phone: '19977776666' });

    expect(pedido.request.method).toBe('PUT');
    expect(pedido.request.body).toEqual({ phone: '19977776666' });
    expect(recebido?.phone).toBe('19977776666');
  });

  it('lista as consultas liberadas em /me/consultations', () => {
    const consultas: MinhaConsulta[] = [
      { id: 9, data: '2026-10-15T13:00:00Z', titulo: 'Laudo Médico Gerado por IA', liberado_em: '2026-10-15T14:00:00Z', laudo: '### Conduta\nRepouso', medico_nome: 'Dra. Helena Martins' }
    ];
    let recebido: MinhaConsulta[] | undefined;

    service.minhasConsultas().subscribe(lista => (recebido = lista));
    controle.expectOne(`${API}/me/consultations`).flush(consultas);

    expect(recebido).toEqual(consultas);
  });

  it('lê os pedidos e os resultados de exame do próprio prontuário, sem id na URL', () => {
    const pedidos: MeuPedidoDeExame[] = [
      { id: 3, medico_nome: 'Dra. Helena Martins', medico_crm: null, data: '2026-11-03T13:00:00Z', indicacao_clinica: null, exames: [{ id: 30, descricao: 'Hemograma' }] }
    ];
    let recebidos: MeuPedidoDeExame[] | undefined;
    let resultados: MeuResultadoDeExame[] | undefined;

    service.meusPedidos().subscribe(lista => (recebidos = lista));
    service.meusResultados().subscribe(lista => (resultados = lista));
    const pedido = controle.expectOne(`${API}/me/exam-requests`);
    pedido.flush(pedidos);
    controle.expectOne(`${API}/me/exam-results`).flush([]);

    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(recebidos).toEqual(pedidos);
    expect(resultados).toEqual([]);
  });

  it('envia o PDF em multipart para /me/exam-results com o vínculo ao exame', () => {
    const arquivo = new File(['%PDF'], 'hemograma.pdf', { type: 'application/pdf' });

    service.enviarResultado({ arquivo, titulo: ' ', examRequestItemId: 30 }).subscribe();
    const pedido = controle.expectOne(`${API}/me/exam-results`);
    const corpo = pedido.request.body as FormData;

    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect((corpo.get('file') as File).name).toBe('hemograma.pdf');
    expect(corpo.has('titulo')).toBe(false);
    expect(corpo.get('exam_request_item_id')).toBe('30');
    pedido.flush({}, { status: 201, statusText: 'Created' });
  });

  it('baixa o PDF do resultado como blob, com o Bearer da sessão', () => {
    let recebido: Blob | undefined;

    service.arquivoDoResultado(8).subscribe(blob => (recebido = blob));
    const pedido = controle.expectOne(`${API}/me/exam-results/8/arquivo`);
    pedido.flush(new Blob(['%PDF'], { type: 'application/pdf' }));

    expect(pedido.request.responseType).toBe('blob');
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(recebido?.size).toBe(4);
  });

  it('exclui o próprio resultado com DELETE em /me/exam-results/{id}, com o Bearer da sessão', () => {
    let concluiu = false;

    service.excluirResultado(8).subscribe(() => (concluiu = true));
    const pedido = controle.expectOne(`${API}/me/exam-results/8`);
    expect(pedido.request.method).toBe('DELETE');
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    pedido.flush(null, { status: 204, statusText: 'No Content' });

    expect(concluiu).toBe(true);
  });

  it('conta sem prontuário recebe 403: reconhecido como tal, sem derrubar a sessão nem navegar', () => {
    const erros: HttpErrorResponse[] = [];

    service.meuCadastro().subscribe({ error: (erro: HttpErrorResponse) => erros.push(erro) });
    controle.expectOne(`${API}/me/patient`).flush(
      { detail: 'Sua conta ainda não está ligada a um prontuário.' },
      { status: 403, statusText: 'Forbidden' }
    );

    expect(semProntuario(erros[0])).toBe(true);
    expect(TestBed.inject(AuthService).logado()).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it.each([0, 401, 500])('status %i não é tratado como conta sem prontuário', (status) => {
    expect(semProntuario(new HttpErrorResponse({ status }))).toBe(false);
  });
});
