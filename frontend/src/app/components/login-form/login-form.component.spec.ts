import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LoginFormComponent } from './login-form.component';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const USUARIO: UsuarioSessao = {
  id: 2,
  name: 'Carla Souza',
  email: 'recepcao@medvoice.local',
  role: 'recepcionista',
  specialty: null,
  patient_id: null
};

describe('LoginFormComponent', () => {
  let component: LoginFormComponent;
  let controle: HttpTestingController;
  let emitidos: UsuarioSessao[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LoginFormComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    component = TestBed.createComponent(LoginFormComponent).componentInstance;
    controle = TestBed.inject(HttpTestingController);
    emitidos = [];
    component.autenticado.subscribe(usuario => emitidos.push(usuario));
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function enviar(): void {
    component.loginForm.setValue({ email: 'recepcao@medvoice.local', password: crypto.randomUUID() });
    component.onSubmit();
  }

  it('não chama a API com o formulário inválido e marca os campos', () => {
    component.onSubmit();

    controle.expectNone(`${API}/auth/login`);
    expect(component.isFieldInvalid('email')).toBe(true);
    expect(component.isFieldInvalid('password')).toBe(true);
  });

  it('emite o usuário autenticado e limpa a senha', () => {
    enviar();
    controle.expectOne(`${API}/auth/login`).flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario: USUARIO });

    expect(emitidos).toEqual([USUARIO]);
    expect(component.loginForm.controls.password.value).toBe('');
    expect(component.isSubmitting()).toBe(false);
  });

  it('401 mostra "E-mail ou senha inválidos." pelo status, sem emitir', () => {
    enviar();
    controle.expectOne(`${API}/auth/login`).flush({ detail: 'texto qualquer do servidor' }, { status: 401, statusText: 'Unauthorized' });

    expect(component.errorMessage()).toBe('E-mail ou senha inválidos.');
    expect(emitidos).toEqual([]);
  });

  it.each([
    ['240', 'Conta temporariamente bloqueada. Tente novamente em 4 min.'],
    ['61', 'Conta temporariamente bloqueada. Tente novamente em 2 min.'],
    ['30', 'Conta temporariamente bloqueada. Tente novamente em 1 min.'],
    ['abc', 'Conta temporariamente bloqueada. Tente novamente em alguns minutos.'],
    [null, 'Conta temporariamente bloqueada. Tente novamente em alguns minutos.']
  ])('429 com Retry-After %s mostra o tempo restante', (retryAfter, mensagem) => {
    enviar();
    const headers: Record<string, string> = retryAfter === null ? {} : { 'Retry-After': retryAfter };
    controle.expectOne(`${API}/auth/login`).flush({ detail: 'Muitas tentativas.' }, { status: 429, statusText: 'Too Many Requests', headers });

    expect(component.errorMessage()).toBe(mensagem);
    expect(emitidos).toEqual([]);
  });

  it('outro erro com detail em texto mostra o detail', () => {
    enviar();
    controle.expectOne(`${API}/auth/login`).flush({ detail: 'Serviço em manutenção.' }, { status: 503, statusText: 'Service Unavailable' });

    expect(component.errorMessage()).toBe('Serviço em manutenção.');
  });

  it('mostra a mensagem de conexão quando o servidor não responde', () => {
    enviar();
    controle.expectOne(`${API}/auth/login`).error(new ProgressEvent('error'));

    expect(component.errorMessage()).toContain('Não foi possível conectar ao servidor');
  });
});
