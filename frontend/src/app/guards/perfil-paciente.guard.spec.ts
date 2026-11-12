import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, convertToParamMap, provideRouter } from '@angular/router';
import { perfilPacienteGuard } from './perfil-paciente.guard';
import { UsuarioSessao } from '../models/auth.model';
import { Papel } from '../models/enums';

function rodar(role: Papel | null): string | boolean {
  if (role !== null) {
    const usuario: UsuarioSessao = { id: 1, name: 'Teste', email: 'teste@medvoice.local', role, specialty: null, patient_id: null };
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario }));
  }
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient()] });
  const rota = { paramMap: convertToParamMap({ id: '5' }) } as ActivatedRouteSnapshot;
  const resultado = TestBed.runInInjectionContext(() =>
    perfilPacienteGuard(rota, { url: '/patients/5' } as RouterStateSnapshot)
  );
  return resultado instanceof UrlTree ? TestBed.inject(Router).serializeUrl(resultado) : (resultado as boolean);
}

describe('perfilPacienteGuard', () => {
  afterEach(() => sessionStorage.clear());

  it('libera o médico', () => {
    expect(rodar('medico')).toBe(true);
  });

  it('leva a recepcionista à edição do cadastro do mesmo paciente', () => {
    expect(rodar('recepcionista')).toBe('/patients/edit/5');
  });

  it('leva o administrador à edição do cadastro, sem abrir o perfil clínico', () => {
    expect(rodar('administrador')).toBe('/patients/edit/5');
  });

  it('manda o paciente para /sem-acesso', () => {
    expect(rodar('paciente')).toBe('/sem-acesso');
  });

  it('sem sessão manda para /login com returnUrl', () => {
    expect(rodar(null)).toBe('/login?returnUrl=%2Fpatients%2F5');
  });
});
