import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { PortalComponent } from './portal.component';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { UsuarioSessao } from '../../models/auth.model';
import { MinhaConsulta } from '../../models/me.model';
import { Appointment } from '../../models/appointment.model';
import { dataLocal, somarDias } from '../../utils/data-local';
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
  titulo: 'Retorno de cefaleia',
  liberado_em: '2026-10-15T15:00:00Z',
  laudo: '### Queixa principal\nDor de cabeça\n\n### Conduta\nRepouso\nHidratação',
  medico_nome: 'Dra. Helena Martins'
};

const HORA = 3_600_000;

function daqui(horas: number): string {
  return new Date(Date.now() + horas * HORA).toISOString();
}

function agendamento(campos: Partial<Appointment>): Appointment {
  return {
    id: 1,
    inicio: daqui(24),
    fim: daqui(24.5),
    status: 'agendado',
    origem: 'paciente',
    medico_id: 1,
    medico_nome: 'Dr. Paulo Lima',
    medico_especialidade: 'clinica_geral', medico_especialidade_nome: 'Clínica Geral',
    paciente_id: 5,
    paciente_nome: null,
    consultation_id: null,
    ...campos
  };
}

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

  function pedidoDasProximas(): TestRequest {
    return controle.expectOne(pedido => pedido.url === `${API}/me/appointments`);
  }

  function proximas(agendamentos: Appointment[] = []): void {
    pedidoDasProximas().flush(agendamentos);
    fixture.detectChanges();
  }

  function carregar(consultas: MinhaConsulta[] = [CONSULTA], agendamentos: Appointment[] = []): void {
    controle.expectOne(`${API}/me/consultations`).flush(consultas);
    proximas(agendamentos);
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
    expect(secoes.map(secao => secao.querySelector('h4')?.textContent?.trim())).toEqual(['Queixa principal', 'Conduta']);
    expect(secoes[1].querySelector('p')?.textContent).toBe('Repouso\nHidratação');
    expect(tela()).toContain('Dra. Helena Martins');
    expect(tela()).toContain('15/10/2026');
  });

  it('cada laudo tem o título que veio do servidor como cabeçalho, em texto', () => {
    carregar([{ ...CONSULTA, titulo: '<b>Retorno</b> de cefaleia' }]);

    const titulo = (fixture.nativeElement as HTMLElement).querySelector('.consulta h3.consulta-titulo');
    expect(titulo?.textContent?.trim()).toBe('<b>Retorno</b> de cefaleia');
    expect(titulo?.querySelector('b')).toBeNull();
  });

  it('sem título na resposta, o cabeçalho do laudo é o neutro, nunca o da IA', () => {
    carregar([{ ...CONSULTA, titulo: null }]);

    expect((fixture.nativeElement as HTMLElement).querySelector('.consulta-titulo')?.textContent?.trim()).toBe('Laudo Médico');
    expect(tela()).not.toContain('Gerado por IA');
  });

  it('sem laudo liberado, diz quando eles aparecem', () => {
    carregar([]);

    expect(tela()).toContain('Seus laudos aparecem aqui depois que o médico os revisar.');
    expect(elemento('.consulta')).toBeNull();
  });

  it('conta sem prontuário vê a orientação, e não um portal vazio', () => {
    controle.expectOne(`${API}/me/consultations`).flush({ detail: 'Sua conta ainda não está ligada a um prontuário.' }, { status: 403, statusText: 'Forbidden' });
    pedidoDasProximas().flush({ detail: 'Sua conta ainda não está ligada a um prontuário.' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();

    expect(elemento('.proximas')).toBeNull();
    expect(tela()).toContain('Sua conta ainda não está ligada a um prontuário. Fale com a recepção.');
    expect(tela()).not.toContain('Seus laudos aparecem aqui');
    expect(TestBed.inject(AuthService).logado()).toBe(true);
  });

  it('falha ao carregar oferece Tentar novamente, que busca de novo', () => {
    controle.expectOne(`${API}/me/consultations`).flush(null, { status: 500, statusText: 'erro' });
    proximas();
    expect(tela()).toContain('Não foi possível carregar os seus laudos.');

    clicar('.portal-aviso .btn-primario');
    controle.expectOne(`${API}/me/consultations`).flush([CONSULTA]);
    fixture.detectChanges();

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

  describe('Próximas consultas', () => {
    it('pede à agenda do paciente os 31 dias a partir de hoje', () => {
      const hoje = dataLocal(new Date());

      const pedido = pedidoDasProximas();
      expect(pedido.request.params.get('data_inicio')).toBe(hoje);
      expect(pedido.request.params.get('data_fim')).toBe(somarDias(hoje, 30));
      pedido.flush([]);
      controle.expectOne(`${API}/me/consultations`).flush([CONSULTA]);
    });

    it('mostra só agendadas e confirmadas que ainda não terminaram, da mais próxima à mais distante, acima dos laudos', () => {
      carregar([CONSULTA], [
        agendamento({ id: 2, status: 'confirmado', inicio: daqui(48), fim: daqui(48.5), medico_nome: 'Dra. Beatriz Costa', medico_especialidade: 'cardiologia', medico_especialidade_nome: 'Cardiologia e Arritmias' }),
        agendamento({ id: 1, status: 'agendado', inicio: daqui(2), fim: daqui(2.5), medico_nome: 'Dr. Paulo Lima', medico_especialidade: null, medico_especialidade_nome: null }),
        agendamento({ id: 3, status: 'cancelado', inicio: daqui(5), fim: daqui(5.5), medico_nome: 'Cancelada' }),
        agendamento({ id: 4, status: 'faltou', inicio: daqui(-3), fim: daqui(-2.5), medico_nome: 'Faltou' }),
        agendamento({ id: 5, status: 'agendado', inicio: daqui(-2), fim: daqui(-1), medico_nome: 'Já terminou' })
      ]);

      const linhas = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.proxima'));
      expect(linhas.map(linha => linha.querySelector('.proxima__medico span')?.textContent?.trim())).toEqual(['Dr. Paulo Lima', 'Dra. Beatriz Costa']);
      expect(linhas[0].querySelector('.proxima__status')?.textContent?.trim()).toBe('Agendado');
      expect(linhas[1].querySelector('.proxima__status')?.textContent?.trim()).toBe('Confirmado');
      expect(linhas[1].querySelector('.proxima__status svg')).not.toBeNull();
      expect(linhas[0].querySelector('.proxima__especialidade')).toBeNull();
      expect(linhas[1].querySelector('.proxima__especialidade')?.textContent?.trim()).toBe('Cardiologia e Arritmias');
      expect(linhas[0].querySelector('.proxima__quando strong')?.textContent).toMatch(/^[a-zá]{3}, \d{2}\/\d{2}$/);
      const quadro = elemento('.proximas')!;
      const laudos = elemento('#titulo-consultas')!;
      expect(quadro.compareDocumentPosition(laudos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('sem nenhuma consulta marcada, oferece o atalho para agendar', () => {
      carregar([CONSULTA], [agendamento({ status: 'cancelado' })]);

      expect(elemento('.proximas')?.textContent).toContain('Nenhuma consulta marcada.');
      expect(elemento<HTMLAnchorElement>('.proximas a')?.getAttribute('href')).toBe('/agendar');
      expect(elemento('.proxima')).toBeNull();
    });

    it('a falha do quadro não derruba os laudos, e Tentar novamente busca só as consultas', () => {
      controle.expectOne(`${API}/me/consultations`).flush([CONSULTA]);
      pedidoDasProximas().flush(null, { status: 500, statusText: 'erro' });
      fixture.detectChanges();

      expect(tela()).toContain('Não foi possível carregar as suas próximas consultas.');
      expect(elemento('.consulta')).not.toBeNull();

      clicar('.proximas__falha .btn-secundario');
      controle.expectNone(`${API}/me/consultations`);
      proximas([agendamento({ medico_nome: 'Dr. Paulo Lima' })]);

      expect(elemento('.proximas__falha')).toBeNull();
      expect(elemento('.proxima')?.textContent).toContain('Dr. Paulo Lima');
    });
  });
});
