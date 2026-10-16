import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { MeService, semProntuario } from './me.service';
import { AuthService } from './auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { MeuCadastro, MinhaConsulta } from '../models/me.model';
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
      { id: 9, data: '2026-10-15T13:00:00Z', liberado_em: '2026-10-15T14:00:00Z', laudo: '### Conduta\nRepouso', medico_nome: 'Dra. Helena Martins' }
    ];
    let recebido: MinhaConsulta[] | undefined;

    service.minhasConsultas().subscribe(lista => (recebido = lista));
    controle.expectOne(`${API}/me/consultations`).flush(consultas);

    expect(recebido).toEqual(consultas);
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
