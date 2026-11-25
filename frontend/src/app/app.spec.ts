import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { App } from './app';
import { SidebarComponent } from './components/sidebar/sidebar.component';
import { routes } from './app.routes';
import { AuthService } from './services/auth.service';
import { CarregandoService } from './services/carregando.service';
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

  it('a tela de login aparece sem a sidebar e sem a barra do topo', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/login');
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('app-login')).toBeTruthy();
    expect(compiled.querySelector('app-sidebar')).toBeNull();
    expect(compiled.querySelector('.app-shell__topbar')).toBeNull();
  });

  it('a barra de carregando aparece enquanto há requisição e o conteúdo fica aria-busy', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/login');
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const carregando = TestBed.inject(CarregandoService);
    expect(compiled.querySelector('.app-shell__carregando')).toBeNull();
    expect(compiled.querySelector('main')?.getAttribute('aria-busy')).toBe('false');

    carregando.comecar();
    fixture.detectChanges();

    const barra = compiled.querySelector('.app-shell__carregando');
    expect(barra?.getAttribute('role')).toBe('progressbar');
    expect(barra?.getAttribute('aria-label')).toBe('Carregando');
    expect(compiled.querySelector('main')?.getAttribute('aria-busy')).toBe('true');

    carregando.terminar();
    fixture.detectChanges();
    expect(compiled.querySelector('.app-shell__carregando')).toBeNull();
  });

  describe('gaveta do menu', () => {
    let fixture: ComponentFixture<App>;
    let compiled: HTMLElement;

    beforeEach(async () => {
      fixture = TestBed.createComponent(App);
      compiled = fixture.nativeElement as HTMLElement;
      TestBed.inject(AuthService).login('medica@medvoice.local', crypto.randomUUID()).subscribe();
      TestBed.inject(HttpTestingController).expectOne(`${environment.apiUrl}/auth/login`).flush({
        access_token: crypto.randomUUID(),
        token_type: 'bearer',
        usuario: { id: 7, name: 'Dra. Helena Martins', email: 'medica@medvoice.local', role: 'medico', specialty: 'clinica_geral', patient_id: null }
      });
      await fixture.whenStable();
    });

    function hamburguer(): HTMLButtonElement {
      return compiled.querySelector<HTMLButtonElement>('.app-shell__menu')!;
    }

    function aberta(): boolean {
      return compiled.querySelector('app-sidebar')!.classList.contains('is-open');
    }

    async function abrir(): Promise<void> {
      hamburguer().click();
      await fixture.whenStable();
    }

    it('começa fechada, e o hambúrguer abre a gaveta com o fundo escurecido', async () => {
      expect(hamburguer().getAttribute('aria-expanded')).toBe('false');
      expect(hamburguer().getAttribute('aria-controls')).toBe('menu-principal');
      expect(compiled.querySelector('#menu-principal')).toBeTruthy();
      expect(aberta()).toBe(false);
      expect(compiled.querySelector('.app-shell__backdrop')).toBeNull();

      await abrir();

      expect(hamburguer().getAttribute('aria-expanded')).toBe('true');
      expect(aberta()).toBe(true);
      expect(compiled.querySelector('.app-shell__backdrop')).toBeTruthy();
    });

    it('fecha ao clicar no fundo escurecido', async () => {
      await abrir();

      compiled.querySelector<HTMLElement>('.app-shell__backdrop')!.click();
      await fixture.whenStable();

      expect(aberta()).toBe(false);
      expect(compiled.querySelector('.app-shell__backdrop')).toBeNull();
    });

    it('fecha sozinha ao navegar', async () => {
      await abrir();

      await TestBed.inject(Router).navigateByUrl('/sem-acesso');
      await fixture.whenStable();

      expect(aberta()).toBe(false);
    });

    it('fecha quando a sidebar avisa que um item foi escolhido, mesmo sem navegação', async () => {
      await abrir();

      fixture.debugElement.query(By.directive(SidebarComponent)).injector.get(SidebarComponent).itemEscolhido.emit();
      await fixture.whenStable();

      expect(aberta()).toBe(false);
    });

    it('fecha com Esc', async () => {
      await abrir();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await fixture.whenStable();

      expect(aberta()).toBe(false);
    });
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
