import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AdminService } from './admin.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { AdminUser, HorariosDoMedico, LinkDeSenha, Painel } from '../models/admin.model';
import { UsuarioSessao } from '../models/auth.model';
import { EspecialidadeCadastrada } from '../models/specialty.model';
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

  describe('contas', () => {
    let servico: AdminService;
    let controle: HttpTestingController;

    beforeEach(() => {
      sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: ADMINISTRADOR }));
      TestBed.configureTestingModule({
        providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
      });
      servico = TestBed.inject(AdminService);
      controle = TestBed.inject(HttpTestingController);
    });

    const CONTA: AdminUser = {
      id: 6, name: 'Dra. Fernanda Castro', email: 'fernanda@exemplo.test', role: 'medico', specialty: 'pediatria', specialty_nome: 'Pediatria', crm: '345678-SP',
      duracao_consulta_min: 20, is_active: true, tem_senha: false, sem_horario: true, created_at: '2026-11-10T12:00:00Z'
    };

    it('lista sem filtro quando o papel e a situação são "todos"', () => {
      let recebidas: AdminUser[] | undefined;
      servico.listarContas({ role: null, ativo: null }).subscribe(contas => (recebidas = contas));
      const pedido = controle.expectOne(req => req.url === `${API}/admin/users`);
      pedido.flush([CONTA]);

      expect(pedido.request.method).toBe('GET');
      expect(pedido.request.params.keys()).toEqual([]);
      expect(recebidas).toEqual([CONTA]);
    });

    it.each([
      [{ role: 'medico', ativo: true } as const, 'role=medico&ativo=true'],
      [{ role: 'paciente', ativo: false } as const, 'role=paciente&ativo=false'],
      [{ role: null, ativo: false } as const, 'ativo=false'],
      [{ role: 'administrador', ativo: null } as const, 'role=administrador']
    ])('lista com o filtro %j na query', (filtro, query) => {
      servico.listarContas(filtro).subscribe();
      const pedido = controle.expectOne(req => req.url === `${API}/admin/users`);
      pedido.flush([]);

      expect(pedido.request.urlWithParams).toBe(`${API}/admin/users?${query}`);
    });

    it.each([
      ['inativar', (id: number) => servico.inativar(id)],
      ['ativar', (id: number) => servico.ativar(id)]
    ] as const)('%s faz POST na rota da ação e devolve a conta', (acao, chamar) => {
      let recebida: AdminUser | undefined;
      chamar(6).subscribe(conta => (recebida = conta));
      const pedido = controle.expectOne(`${API}/admin/users/6/${acao}`);
      pedido.flush({ ...CONTA, is_active: acao === 'ativar' });

      expect(pedido.request.method).toBe('POST');
      expect(recebida?.is_active).toBe(acao === 'ativar');
    });

    it('exclui com o e-mail digitado na query confirmacao, sem mexer no texto', () => {
      let terminou = false;
      servico.excluir(6, ' Fernanda@Exemplo.test').subscribe(() => (terminou = true));
      const pedido = controle.expectOne(req => req.url === `${API}/admin/users/6`);
      pedido.flush(null, { status: 204, statusText: 'No Content' });

      expect(pedido.request.method).toBe('DELETE');
      expect(pedido.request.params.get('confirmacao')).toBe(' Fernanda@Exemplo.test');
      expect(terminou).toBe(true);
    });

    it('lê uma conta pelo id', () => {
      let recebida: AdminUser | undefined;
      servico.verConta(6).subscribe(conta => (recebida = conta));
      const pedido = controle.expectOne(`${API}/admin/users/6`);
      pedido.flush(CONTA);

      expect(pedido.request.method).toBe('GET');
      expect(recebida).toEqual(CONTA);
    });

    it('cria a conta com POST no /admin/users', () => {
      const nova = { name: 'Bruno Teixeira', email: 'bruno@exemplo.test', role: 'recepcionista' } as const;
      servico.criarConta(nova).subscribe();
      const pedido = controle.expectOne(`${API}/admin/users`);
      pedido.flush({ ...CONTA, id: 20, role: 'recepcionista' }, { status: 201, statusText: 'Created' });

      expect(pedido.request.method).toBe('POST');
      expect(pedido.request.body).toEqual(nova);
    });

    it('edita a conta com PUT no /admin/users/{id}', () => {
      const alteracao = { name: 'Dra. Fernanda Castro', email: 'fernanda@exemplo.test', crm: '345678-SP', specialty: 'pediatria', duracao_consulta_min: 40 } as const;
      servico.editarConta(6, alteracao).subscribe();
      const pedido = controle.expectOne(`${API}/admin/users/6`);
      pedido.flush(CONTA);

      expect(pedido.request.method).toBe('PUT');
      expect(pedido.request.body).toEqual(alteracao);
    });

    it('gera o link de senha com POST e devolve o envio', () => {
      let recebido: LinkDeSenha | undefined;
      servico.gerarLinkDeSenha(6).subscribe(envio => (recebido = envio));
      const pedido = controle.expectOne(`${API}/admin/users/6/link-de-senha`);
      pedido.flush({ email_mascarado: 'fe***@exemplo.test', expira_em: '2026-11-12T15:30:00Z', link: null, envio: 'enviado' }, { status: 201, statusText: 'Created' });

      expect(pedido.request.method).toBe('POST');
      expect(recebido?.email_mascarado).toBe('fe***@exemplo.test');
    });

    it('lê os horários de atendimento com GET no /admin/users/{id}/horarios', () => {
      const grade: HorariosDoMedico = { duracao_consulta_min: 30, janelas: [{ dia_semana: 0, hora_inicio: '08:00:00', hora_fim: '12:00:00' }] };
      let recebida: HorariosDoMedico | undefined;
      servico.verHorarios(6).subscribe(resposta => (recebida = resposta));
      const pedido = controle.expectOne(`${API}/admin/users/6/horarios`);
      pedido.flush(grade);

      expect(pedido.request.method).toBe('GET');
      expect(recebida).toEqual(grade);
    });

    it('salva os horários com PUT e manda as horas sempre em HH:MM, mesmo as que vieram com segundos', () => {
      servico
        .definirHorarios(6, {
          duracao_consulta_min: 40,
          janelas: [
            { dia_semana: 0, hora_inicio: '08:00:00', hora_fim: '12:00:00' },
            { dia_semana: 2, hora_inicio: '13:30', hora_fim: '18:00' }
          ]
        })
        .subscribe();
      const pedido = controle.expectOne(`${API}/admin/users/6/horarios`);
      pedido.flush({ duracao_consulta_min: 40, janelas: [] });

      expect(pedido.request.method).toBe('PUT');
      expect(pedido.request.body).toEqual({
        duracao_consulta_min: 40,
        janelas: [
          { dia_semana: 0, hora_inicio: '08:00', hora_fim: '12:00' },
          { dia_semana: 2, hora_inicio: '13:30', hora_fim: '18:00' }
        ]
      });
    });

    it('salva a grade vazia, que deixa o médico sem horário', () => {
      servico.definirHorarios(6, { duracao_consulta_min: 30, janelas: [] }).subscribe();
      const pedido = controle.expectOne(`${API}/admin/users/6/horarios`);
      pedido.flush({ duracao_consulta_min: 30, janelas: [] });

      expect(pedido.request.body).toEqual({ duracao_consulta_min: 30, janelas: [] });
    });
  });

  describe('especialidades', () => {
    let servico: AdminService;
    let controle: HttpTestingController;
    let token: string;

    const PEDIATRIA: EspecialidadeCadastrada = { code: 'pediatria', name: 'Pediatria', is_active: true, medicos_ativos: 1, medicos: 2 };

    beforeEach(() => {
      token = crypto.randomUUID();
      sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: token, usuario: ADMINISTRADOR }));
      TestBed.configureTestingModule({
        providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
      });
      servico = TestBed.inject(AdminService);
      controle = TestBed.inject(HttpTestingController);
    });

    it('lista no /admin/especialidades com a sessão do administrador', () => {
      let recebidas: EspecialidadeCadastrada[] | undefined;
      servico.listarEspecialidades().subscribe(lista => (recebidas = lista));
      const pedido = controle.expectOne(`${API}/admin/especialidades`);
      pedido.flush([PEDIATRIA]);

      expect(pedido.request.method).toBe('GET');
      expect(pedido.request.headers.get('Authorization') === `Bearer ${token}`).toBe(true);
      expect(recebidas).toEqual([PEDIATRIA]);
    });

    it('cria com POST levando só o nome', () => {
      servico.criarEspecialidade({ name: 'Ortopedia' }).subscribe();
      const pedido = controle.expectOne(`${API}/admin/especialidades`);
      pedido.flush({ ...PEDIATRIA, code: 'ortopedia', name: 'Ortopedia', medicos_ativos: 0, medicos: 0 }, { status: 201, statusText: 'Created' });

      expect(pedido.request.method).toBe('POST');
      expect(pedido.request.body).toEqual({ name: 'Ortopedia' });
    });

    it('renomeia com PUT no código, levando só o nome', () => {
      servico.renomearEspecialidade('pediatria', { name: 'Pediatria geral' }).subscribe();
      const pedido = controle.expectOne(`${API}/admin/especialidades/pediatria`);
      pedido.flush({ ...PEDIATRIA, name: 'Pediatria geral' });

      expect(pedido.request.method).toBe('PUT');
      expect(pedido.request.body).toEqual({ name: 'Pediatria geral' });
    });

    it.each([
      ['inativarEspecialidade', 'inativar'],
      ['ativarEspecialidade', 'ativar']
    ] as const)('%s faz POST em /{code}/%s sem corpo', (metodo, acao) => {
      servico[metodo]('pediatria').subscribe();
      const pedido = controle.expectOne(`${API}/admin/especialidades/pediatria/${acao}`);
      pedido.flush(PEDIATRIA);

      expect(pedido.request.method).toBe('POST');
      expect(pedido.request.body).toEqual({});
    });

    it('exclui com DELETE no código', () => {
      let terminou = false;
      servico.excluirEspecialidade('pediatria').subscribe(() => (terminou = true));
      const pedido = controle.expectOne(`${API}/admin/especialidades/pediatria`);
      pedido.flush(null, { status: 204, statusText: 'No Content' });

      expect(pedido.request.method).toBe('DELETE');
      expect(terminou).toBe(true);
    });
  });
});
