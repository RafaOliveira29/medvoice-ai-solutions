import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { PortalComponent } from './portal.component';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const PACIENTE: UsuarioSessao = {
  id: 12,
  name: 'Maria Conceição',
  email: 'maria@medvoice.local',
  role: 'paciente',
  specialty: null,
  patient_id: 5
};

@Component({ template: '' })
class TelaVazia {}

describe('PortalComponent', () => {
  let fixture: ComponentFixture<PortalComponent>;
  let controle: HttpTestingController;

  beforeEach(async () => {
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
    await fixture.whenStable();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  it('cumprimenta o paciente pelo nome da sessão e diz que o acesso está pronto', () => {
    const tela = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(tela).toContain('Olá, Maria Conceição');
    expect(tela).toContain('acesso ao MedVoice está pronto');
  });

  it('Sair encerra a sessão no servidor e na aba e leva ao login', async () => {
    const router = TestBed.inject(Router);
    const botao = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.btn-primary')!;

    botao.click();
    controle.expectOne(`${API}/auth/logout`).flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();

    expect(TestBed.inject(AuthService).logado()).toBe(false);
    expect(router.url).toBe('/login');
  });
});
