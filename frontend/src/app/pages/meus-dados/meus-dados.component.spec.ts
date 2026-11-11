import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideEnvironmentNgxMask } from 'ngx-mask';
import { MeusDadosComponent } from './meus-dados.component';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { UsuarioSessao } from '../../models/auth.model';
import { MeuCadastro } from '../../models/me.model';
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

describe('MeusDadosComponent', () => {
  let fixture: ComponentFixture<MeusDadosComponent>;
  let controle: HttpTestingController;

  beforeEach(() => {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: PACIENTE }));
    TestBed.configureTestingModule({
      imports: [MeusDadosComponent],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideEnvironmentNgxMask()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MeusDadosComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function carregar(cadastro: MeuCadastro = CADASTRO): void {
    controle.expectOne(`${API}/me/patient`).flush(cadastro);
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

  it('carrega só o cadastro pela rota /me e mostra os dados, sem os laudos', () => {
    expect(tela()).toContain('Carregando os seus dados');

    carregar();

    controle.expectNone(`${API}/me/consultations`);
    expect(elemento('h1')?.textContent).toBe('Meus dados');
    expect(tela()).toContain('(19) 98888-7777');
    expect(tela()).toContain('34 anos');
    expect(tela()).toContain('é o seu login');
    expect(tela()).not.toContain('Minhas consultas');
  });

  it('dado ausente aparece como travessão', () => {
    carregar({ ...CADASTRO, age: null, gender: null, phone: null, observations: null });

    const valores = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.dados dd')).map(dd => dd.textContent?.trim());
    expect(valores.slice(2)).toEqual(['—', '—', '—', '—']);
  });

  it('conta sem prontuário vê a orientação, e não um cadastro vazio', () => {
    controle.expectOne(`${API}/me/patient`).flush({ detail: 'Sua conta ainda não está ligada a um prontuário.' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();

    expect(tela()).toContain('Sua conta ainda não está ligada a um prontuário. Fale com a recepção.');
    expect(elemento('.dados')).toBeNull();
    expect(TestBed.inject(AuthService).logado()).toBe(true);
  });

  it('falha ao carregar oferece Tentar novamente, que busca de novo', () => {
    controle.expectOne(`${API}/me/patient`).flush(null, { status: 500, statusText: 'erro' });
    fixture.detectChanges();
    expect(tela()).toContain('Não foi possível carregar os seus dados.');

    clicar('.portal-aviso .btn-primario');
    carregar();

    expect(tela()).toContain('34 anos');
  });

  it('Editar abre os quatro campos com os valores atuais; nome e e-mail não se editam', () => {
    carregar();

    clicar('.dados-cabecalho .btn-secundario');

    expect(fixture.componentInstance.cadastroForm.getRawValue()).toEqual({ age: 34, gender: 'Feminino', phone: '19988887777', observations: 'Alergia a dipirona' });
    expect(elemento('#dados-idade')).not.toBeNull();
    expect(elemento('input[formControlName=name], input[formControlName=email]')).toBeNull();
    expect(tela()).toContain('o e-mail é o seu login');
  });

  it('Cancelar fecha o formulário sem pedido e mantém os dados', () => {
    carregar();
    clicar('.dados-cabecalho .btn-secundario');
    fixture.componentInstance.cadastroForm.patchValue({ phone: '19977776666' });

    clicar('.dados-acoes .btn-secundario');

    controle.expectNone(`${API}/me/patient`);
    expect(elemento('.dados-form')).toBeNull();
    expect(tela()).toContain('(19) 98888-7777');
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

  it('erro ao salvar mostra a mensagem e mantém o formulário aberto', () => {
    carregar();
    clicar('.dados-cabecalho .btn-secundario');

    clicar('.dados-form button[type=submit]');
    controle.expectOne(`${API}/me/patient`).flush({ detail: [] }, { status: 422, statusText: 'Unprocessable Entity' });
    fixture.detectChanges();

    expect(tela()).toContain('Algum dado não foi aceito.');
    expect(elemento('.dados-form')).not.toBeNull();
  });
});
