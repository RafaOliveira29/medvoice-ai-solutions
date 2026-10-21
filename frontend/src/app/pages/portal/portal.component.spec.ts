import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { provideEnvironmentNgxMask } from 'ngx-mask';
import { PortalComponent } from './portal.component';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { UsuarioSessao } from '../../models/auth.model';
import { MeuCadastro, MinhaConsulta } from '../../models/me.model';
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

const CADASTRO: MeuCadastro = {
  name: 'Maria Conceição',
  email: 'maria@exemplo.test',
  age: 34,
  gender: 'Feminino',
  phone: '19988887777',
  observations: 'Alergia a dipirona'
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

describe('PortalComponent', () => {
  let fixture: ComponentFixture<PortalComponent>;
  let controle: HttpTestingController;
  let fragmento: BehaviorSubject<string | null>;

  beforeEach(() => {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: PACIENTE }));
    fragmento = new BehaviorSubject<string | null>(null);
    TestBed.configureTestingModule({
      imports: [PortalComponent],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: TelaVazia }]),
        provideEnvironmentNgxMask(),
        { provide: ActivatedRoute, useValue: { fragment: fragmento } }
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

  function carregar(cadastro: MeuCadastro = CADASTRO, consultas: MinhaConsulta[] = [CONSULTA]): void {
    controle.expectOne(`${API}/me/patient`).flush(cadastro);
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

  it('cumprimenta pelo nome da sessão e carrega os dados só pelas rotas /me', () => {
    expect(tela()).toContain('Olá, Maria Conceição');
    expect(tela()).toContain('Carregando o seu portal');

    carregar();

    expect(tela()).toContain('acesso ao MedVoice está pronto');
    expect(tela()).toContain('(19) 98888-7777');
    expect(tela()).toContain('34 anos');
    expect(tela()).toContain('é o seu login');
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
    carregar(CADASTRO, []);

    expect(tela()).toContain('Seus laudos aparecem aqui depois que o médico os revisar.');
    expect(elemento('.consulta')).toBeNull();
  });

  it('conta sem prontuário vê a orientação, e não um portal vazio', () => {
    controle.expectOne(`${API}/me/patient`).flush({ detail: 'Sua conta ainda não está ligada a um prontuário.' }, { status: 403, statusText: 'Forbidden' });
    expect(controle.expectOne(`${API}/me/consultations`).cancelled).toBe(true);
    fixture.detectChanges();

    expect(tela()).toContain('Sua conta ainda não está ligada a um prontuário. Fale com a recepção.');
    expect(elemento('#meus-dados')).toBeNull();
    expect(tela()).not.toContain('Seus laudos aparecem aqui');
    expect(TestBed.inject(AuthService).logado()).toBe(true);
  });

  it('falha ao carregar oferece Tentar novamente, que busca de novo', () => {
    controle.expectOne(`${API}/me/patient`).flush(null, { status: 500, statusText: 'erro' });
    controle.expectOne(`${API}/me/consultations`);
    fixture.detectChanges();
    expect(tela()).toContain('Não foi possível carregar o seu portal.');

    clicar('.portal-aviso .btn-primario');
    carregar();

    expect(tela()).toContain('Dra. Helena Martins');
  });

  it('Editar abre os quatro campos com os valores atuais; nome e e-mail não se editam', () => {
    carregar();

    clicar('.dados-cabecalho .btn-secundario');

    expect(fixture.componentInstance.cadastroForm.getRawValue()).toEqual({ age: 34, gender: 'Feminino', phone: '19988887777', observations: 'Alergia a dipirona' });
    expect(elemento('#portal-idade')).not.toBeNull();
    expect(elemento('input[formControlName=name], input[formControlName=email]')).toBeNull();
    expect(tela()).toContain('o e-mail é o seu login');
  });

  it('Salvar manda os quatro campos, com o apagado como null, e mostra os dados novos', () => {
    carregar();
    clicar('.dados-cabecalho .btn-secundario');
    fixture.componentInstance.cadastroForm.patchValue({ phone: '19977776666', observations: '' });

    clicar('.dados-form button[type=submit]');
    const pedido = controle.expectOne(`${API}/me/patient`);
    expect(pedido.request.method).toBe('PUT');
    expect(pedido.request.body).toEqual({ age: 34, gender: 'Feminino', phone: '19977776666', observations: null });
    pedido.flush({ ...CADASTRO, phone: '19977776666', observations: null });
    fixture.detectChanges();

    expect(tela()).toContain('Seus dados foram atualizados.');
    expect(tela()).toContain('(19) 97777-6666');
    expect(elemento('.dados-form')).toBeNull();
  });

  it('Salvar segue a régua do servidor: idade inteira e observações até 1000, sem pedido fora dela', () => {
    carregar();
    clicar('.dados-cabecalho .btn-secundario');
    fixture.componentInstance.cadastroForm.patchValue({ age: 34.5, observations: 'x'.repeat(1001) });

    clicar('.dados-form button[type=submit]');

    controle.expectNone(`${API}/me/patient`);
    expect(tela()).toContain('use um número inteiro de 0 a 150');
    expect(tela()).toContain('Use no máximo 1000 caracteres');
  });

  it('Meus dados no menu rola até o card depois que os dados chegam', async () => {
    const original = Element.prototype.scrollIntoView;
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    try {
      fragmento.next('meus-dados');
      expect(rolar).not.toHaveBeenCalled();

      carregar();
      await fixture.whenStable();

      expect(rolar).toHaveBeenCalledTimes(1);
      expect(rolar.mock.contexts[0]).toBe(elemento('#meus-dados'));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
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
