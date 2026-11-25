import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AdminPainelComponent } from './admin-painel.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { Painel } from '../../models/admin.model';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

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

describe('AdminPainelComponent', () => {
  let fixture: ComponentFixture<AdminPainelComponent>;
  let controle: HttpTestingController;

  beforeEach(async () => {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: ADMINISTRADOR }));
    TestBed.configureTestingModule({
      imports: [AdminPainelComponent],
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AdminPainelComponent);
    await fixture.whenStable();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function textos(seletor: string): string[] {
    return Array.from(tela().querySelectorAll(seletor)).map(el => (el.textContent ?? '').replace(/\s+/g, ' ').trim());
  }

  function partes(seletor: string): string[] {
    return Array.from(tela().querySelectorAll(seletor)).map(el => Array.from(el.children).map(filho => (filho.textContent ?? '').trim()).join(' '));
  }

  it('mostra o carregando até o painel chegar', () => {
    expect(tela().querySelector('.mv-estado[role="status"]')?.textContent).toContain('Carregando o painel');
    controle.expectOne(`${API}/admin/painel`).flush(painelDeExemplo());
  });

  it('mostra as contas na ordem dos papéis, com ativas, inativas e sem senha', async () => {
    controle.expectOne(`${API}/admin/painel`).flush(painelDeExemplo());
    await fixture.whenStable();

    expect(textos('.painel__conta .painel__rotulo')).toEqual(['Médicos', 'Recepção', 'Pacientes', 'Administradores']);
    expect(partes('.painel__conta')[1]).toBe('Recepção 1 ativa 1 inativa · 1 sem senha');
    expect(partes('.painel__conta')[2]).toBe('Pacientes 4 ativas 1 inativa · 2 sem senha');
  });

  it('mostra fichas, resultados, agendamentos de hoje e consultas por situação, só com números', async () => {
    controle.expectOne(`${API}/admin/painel`).flush(painelDeExemplo());
    await fixture.whenStable();

    expect(partes('.painel__fichas')[0]).toBe('Fichas de paciente 13 4 com acesso ao portal');
    expect(textos('.painel__resultados .painel__numero')).toEqual(['6']);
    expect(partes('.painel__agendamentos .painel__linha')).toEqual(['Agendado 3', 'Confirmado 2', 'Realizado 1', 'Cancelado 1', 'Faltou 0']);
    expect(tela().textContent).toContain('7 agendamentos no total');
    expect(textos('.painel__consultas dd')).toEqual(['1', '0', '9', '2']);
    expect(tela().textContent).toContain('12 consultas no total');
  });

  it('se o painel falha, avisa e o Tentar novamente busca de novo', async () => {
    controle.expectOne(`${API}/admin/painel`).flush({ detail: 'erro' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(tela().querySelector('[role="alert"]')?.textContent).toContain('Não foi possível carregar o painel.');

    (tela().querySelector('[role="alert"] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    controle.expectOne(`${API}/admin/painel`).flush(painelDeExemplo());
    await fixture.whenStable();

    expect(textos('.painel__conta')).toHaveLength(4);
  });
});
