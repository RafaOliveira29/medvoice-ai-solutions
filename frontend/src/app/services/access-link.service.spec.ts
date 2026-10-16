import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AccessLinkService } from './access-link.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { LinkDeAcesso } from '../models/access-link.model';
import { UsuarioSessao } from '../models/auth.model';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

const RECEPCIONISTA: UsuarioSessao = {
  id: 3,
  name: 'Carla Souza',
  email: 'recepcao@medvoice.local',
  role: 'recepcionista',
  specialty: null,
  patient_id: null
};

describe('AccessLinkService', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    sessionStorage.clear();
  });

  it('gera o acesso com um POST sem corpo, com a sessão de quem está no balcão', () => {
    const token = crypto.randomUUID();
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: token, usuario: RECEPCIONISTA }));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    const resposta: LinkDeAcesso = { email_mascarado: 'm***@exemplo.test', expira_em: '2026-10-18T12:00:00Z', link: null, envio: 'enviado' };
    let recebido: LinkDeAcesso | undefined;

    TestBed.inject(AccessLinkService).gerar(5).subscribe(acesso => (recebido = acesso));
    const pedido = TestBed.inject(HttpTestingController).expectOne(`${API}/patients/5/access-link`);
    pedido.flush(resposta, { status: 201, statusText: 'Created' });

    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toBeNull();
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(recebido).toEqual(resposta);
  });
});
