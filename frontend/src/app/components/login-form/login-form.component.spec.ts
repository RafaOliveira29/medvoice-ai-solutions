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

  it('mostra o detail do 401 sem emitir', () => {
    enviar();
    controle.expectOne(`${API}/auth/login`).flush({ detail: 'E-mail ou senha inválidos.' }, { status: 401, statusText: 'Unauthorized' });

    expect(component.errorMessage()).toBe('E-mail ou senha inválidos.');
    expect(emitidos).toEqual([]);
  });

  it('mostra a mensagem de conexão quando o servidor não responde', () => {
    enviar();
    controle.expectOne(`${API}/auth/login`).error(new ProgressEvent('error'));

    expect(component.errorMessage()).toContain('Não foi possível conectar ao servidor');
  });
});
