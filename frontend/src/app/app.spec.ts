import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { AuthService } from './services/auth.service';
import { environment } from '../environments/environment';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    sessionStorage.clear();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('a tela de login aparece sem a sidebar', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/login');
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('app-login')).toBeTruthy();
    expect(compiled.querySelector('app-sidebar')).toBeNull();
  });

  it('a sidebar aparece com o login e some quando a sessão acaba, sem recarregar a página', async () => {
    const fixture = TestBed.createComponent(App);
    const auth = TestBed.inject(AuthService);
    const compiled = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    expect(compiled.querySelector('app-sidebar')).toBeNull();

    auth.login('medica@medvoice.local', crypto.randomUUID()).subscribe();
    TestBed.inject(HttpTestingController).expectOne(`${environment.apiUrl}/auth/login`).flush({
      access_token: crypto.randomUUID(),
      token_type: 'bearer',
      usuario: { id: 7, name: 'Dra. Helena Martins', email: 'medica@medvoice.local', role: 'medico', specialty: 'clinica_geral', patient_id: null }
    });
    await fixture.whenStable();
    expect(compiled.querySelector('app-sidebar')).toBeTruthy();
    expect(compiled.querySelector('router-outlet')).toBeTruthy();

    auth.limparSessao();
    await fixture.whenStable();
    expect(compiled.querySelector('app-sidebar')).toBeNull();
  });
});
