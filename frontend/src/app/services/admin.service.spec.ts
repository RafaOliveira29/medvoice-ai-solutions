import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AdminService } from './admin.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { Painel } from '../models/admin.model';
import { UsuarioSessao } from '../models/auth.model';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

const ADMINISTRADOR: UsuarioSessao = { id: 9, name: 'Ana Gestora', email: 'gestora@medvoice.local', role: 'administrador', specialty: null, patient_id: null };

function painelDeExemplo(): Painel {
  return {
    contas: [
      { role: 'paciente', ativas: 4, inativas: 1, sem_senha: 2 },
      { role: 'administrador', ativas: 1, inativas: 0, sem_senha: 0 },
      { role: 'medico', ativas: 2, inativas: 0, sem_senha: 0 },
      { role: 'recepcionista', ativas: 1, inativas: 1, sem_senha: 1 }
    ],
    fichas_de_paciente: { total: 13, com_acesso_ativo: 4 },
    consultas_por_status: { pendente: 1, processando: 0, finalizada: 9, erro_processamento: 2 },
    agendamentos_de_hoje_por_status: { agendado: 3, confirmado: 2, realizado: 1, cancelado: 1, faltou: 0 },
    resultados_de_exame: 6
  };
}

describe('AdminService', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    sessionStorage.clear();
  });

  it('busca o painel no /admin/painel com a sessão do administrador', () => {
    const token = crypto.randomUUID();
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: token, usuario: ADMINISTRADOR }));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    let recebido: Painel | undefined;

    TestBed.inject(AdminService).painel().subscribe(painel => (recebido = painel));
    const pedido = TestBed.inject(HttpTestingController).expectOne(`${API}/admin/painel`);
    pedido.flush(painelDeExemplo());

    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(recebido?.fichas_de_paciente.total).toBe(13);
  });
});
