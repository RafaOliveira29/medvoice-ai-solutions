import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRouteSnapshot, CanActivateFn, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { authGuard, papelGuard, publicOnlyGuard } from './auth.guard';
import { UsuarioSessao } from '../models/auth.model';
import { Papel } from '../models/enums';

function entrarComo(role: Papel): void {
  const usuario: UsuarioSessao = { id: 1, name: 'Teste', email: 'teste@medvoice.local', role, specialty: null, patient_id: null };
  sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario }));
}

function rodar(guarda: CanActivateFn, url = '/patients/1'): string | boolean {
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient()] });
  const resultado = TestBed.runInInjectionContext(() =>
    guarda({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot)
  );
  return resultado instanceof UrlTree ? TestBed.inject(Router).serializeUrl(resultado) : (resultado as boolean);
}

describe('guards de sessão', () => {
  afterEach(() => sessionStorage.clear());

  it('authGuard sem sessão manda para /login com returnUrl', () => {
    expect(rodar(authGuard)).toBe('/login?returnUrl=%2Fpatients%2F1');
  });

  it('authGuard com sessão libera', () => {
    entrarComo('recepcionista');
    expect(rodar(authGuard)).toBe(true);
  });

  it('papelGuard libera o papel listado', () => {
    entrarComo('medico');
    expect(rodar(papelGuard('medico'))).toBe(true);
  });

  it('papelGuard manda outro papel para /sem-acesso', () => {
    entrarComo('recepcionista');
    expect(rodar(papelGuard('medico'))).toBe('/sem-acesso');
  });

  it('papelGuard sem sessão manda para /login com returnUrl', () => {
    expect(rodar(papelGuard('medico'))).toBe('/login?returnUrl=%2Fpatients%2F1');
  });

  it('publicOnlyGuard libera quem não está logado', () => {
    expect(rodar(publicOnlyGuard, '/login')).toBe(true);
  });

  it('publicOnlyGuard manda quem já está logado para a raiz', () => {
    entrarComo('medico');
    expect(rodar(publicOnlyGuard, '/login')).toBe('/');
  });
});
