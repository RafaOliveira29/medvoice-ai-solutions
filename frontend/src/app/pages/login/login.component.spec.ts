import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { LoginComponent } from './login.component';
import { UsuarioSessao } from '../../models/auth.model';
import { Papel } from '../../models/enums';

function entrarDepoisDoLogin(role: Papel, returnUrl: string | null): Router {
  const usuario: UsuarioSessao = { id: 1, name: 'Teste', email: 'teste@medvoice.local', role, specialty: null, patient_id: null };
  sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario }));
  const queryParams = returnUrl === null ? {} : { returnUrl };
  TestBed.configureTestingModule({
    imports: [LoginComponent],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } } }
    ]
  });
  const router = TestBed.inject(Router);
  vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  TestBed.createComponent(LoginComponent).componentInstance.entrar();
  return router;
}

describe('LoginComponent', () => {
  afterEach(() => sessionStorage.clear());

  it.each([
    ['/patients/3/consultations/9/process', '/patients/3/consultations/9/process'],
    [null, '/agenda'],
    ['//exemplo.com', '/agenda'],
    ['/\\exemplo.com', '/agenda'],
    ['https://exemplo.com', '/agenda']
  ])('depois do login, returnUrl %s leva a %s', (returnUrl, destino) => {
    const router = entrarDepoisDoLogin('recepcionista', returnUrl);

    expect(router.navigateByUrl).toHaveBeenCalledWith(destino);
  });

  it('sem returnUrl, o paciente vai para a rota inicial dele', () => {
    const router = entrarDepoisDoLogin('paciente', null);

    expect(router.navigateByUrl).toHaveBeenCalledWith('/portal');
  });

  describe('a tela', () => {
    function tela(): HTMLElement {
      TestBed.configureTestingModule({
        imports: [LoginComponent],
        providers: [
          provideRouter([]),
          provideHttpClient(),
          { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } }
        ]
      });
      const fixture = TestBed.createComponent(LoginComponent);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('divide a página entre o painel de apresentação, com a marca clara, e o formulário', () => {
      const pagina = tela();

      expect(pagina.querySelector('.login__painel app-marca')?.classList.contains('marca--clara')).toBe(true);
      expect(pagina.querySelector('.login__acesso app-login-form')).toBeTruthy();
      expect(pagina.querySelectorAll('h1')).toHaveLength(1);
      expect(pagina.querySelector('h1')?.textContent?.trim()).toBe('Entrar');
    });

    it('o painel conta os três passos do fluxo, sem selo de conformidade que não foi auditado', () => {
      const painel = tela().querySelector('.login__painel')!;
      const passos = Array.from(painel.querySelectorAll('.login__passo strong')).map(passo => passo.textContent?.trim());

      expect(passos).toEqual(['Grava a consulta', 'Transcreve no próprio computador', 'Laudo em 4 seções para a sua revisão']);
      expect(painel.textContent).not.toMatch(/LGPD|conformidade|certificad/i);
    });
  });
});
