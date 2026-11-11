import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { PortalComponent } from './portal.component';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { UsuarioSessao } from '../../models/auth.model';
import { MinhaConsulta } from '../../models/me.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const PACIENTE: UsuarioSessao = {
  id: 12,
  name: 'Maria Conceição',
  email: 'maria@exemplo.test',
  role: 'paciente',
  specialty: null,
  patient_id: 5
};

const CONSULTA: MinhaConsulta = {
  id: 9,
  data: '2026-10-15T13:00:00Z',
  liberado_em: '2026-10-15T15:00:00Z',
  laudo: '### Queixa principal\nDor de cabeça\n\n### Conduta\nRepouso\nHidratação',
  medico_nome: 'Dra. Helena Martins'
};

@Component({ template: '' })
class TelaVazia {}

describe('PortalComponent (Início)', () => {
  let fixture: ComponentFixture<PortalComponent>;
  let controle: HttpTestingController;

  beforeEach(() => {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: PACIENTE }));
    TestBed.configureTestingModule({
      imports: [PortalComponent],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: TelaVazia }])
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PortalComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function carregar(consultas: MinhaConsulta[] = [CONSULTA]): void {
    controle.expectOne(`${API}/me/consultations`).flush(consultas);
    fixture.detectChanges();
  }

  function tela(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function elemento<T extends HTMLElement>(seletor: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(seletor);
  }

  function clicar(seletor: string): void {
    elemento<HTMLButtonElement>(seletor)?.click();
    fixture.detectChanges();
  }

  it('cumprimenta pelo nome da sessão e carrega só os laudos, sem os dados de cadastro', () => {
    expect(tela()).toContain('Olá, Maria Conceição');
    expect(tela()).toContain('Carregando os seus laudos');

    carregar();

    controle.expectNone(`${API}/me/patient`);
    expect(tela()).toContain('acesso ao MedVoice está pronto');
    expect(tela()).not.toContain('Meus dados');
    expect(elemento('form')).toBeNull();
  });

  it('mostra cada laudo liberado em seções, com a data e o médico', () => {
    carregar();

    const secoes = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.consulta-secao'));
    expect(secoes.map(secao => secao.querySelector('h3')?.textContent?.trim())).toEqual(['Queixa principal', 'Conduta']);
    expect(secoes[1].querySelector('p')?.textContent).toBe('Repouso\nHidratação');
    expect(tela()).toContain('Dra. Helena Martins');
    expect(tela()).toContain('15/10/2026');
  });

  it('sem laudo liberado, diz quando eles aparecem', () => {
    carregar([]);

    expect(tela()).toContain('Seus laudos aparecem aqui depois que o médico os revisar.');
    expect(elemento('.consulta')).toBeNull();
  });

  it('conta sem prontuário vê a orientação, e não um portal vazio', () => {
    controle.expectOne(`${API}/me/consultations`).flush({ detail: 'Sua conta ainda não está ligada a um prontuário.' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();

    expect(tela()).toContain('Sua conta ainda não está ligada a um prontuário. Fale com a recepção.');
    expect(tela()).not.toContain('Seus laudos aparecem aqui');
    expect(TestBed.inject(AuthService).logado()).toBe(true);
  });

  it('falha ao carregar oferece Tentar novamente, que busca de novo', () => {
    controle.expectOne(`${API}/me/consultations`).flush(null, { status: 500, statusText: 'erro' });
    fixture.detectChanges();
    expect(tela()).toContain('Não foi possível carregar os seus laudos.');

    clicar('.portal-aviso .btn-primario');
    carregar();

    expect(tela()).toContain('Dra. Helena Martins');
  });

  it('Sair encerra a sessão no servidor e na aba e leva ao login', async () => {
    carregar();
    const router = TestBed.inject(Router);

    clicar('.btn-sair');
    controle.expectOne(`${API}/auth/logout`).flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();

    expect(TestBed.inject(AuthService).logado()).toBe(false);
    expect(router.url).toBe('/login');
  });
});
