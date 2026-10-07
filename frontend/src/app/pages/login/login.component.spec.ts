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
    [null, '/patients'],
    ['//exemplo.com', '/patients'],
    ['/\\exemplo.com', '/patients'],
    ['https://exemplo.com', '/patients']
  ])('depois do login, returnUrl %s leva a %s', (returnUrl, destino) => {
    const router = entrarDepoisDoLogin('recepcionista', returnUrl);

    expect(router.navigateByUrl).toHaveBeenCalledWith(destino);
  });

  it('sem returnUrl, o paciente vai para a rota inicial dele', () => {
    const router = entrarDepoisDoLogin('paciente', null);

    expect(router.navigateByUrl).toHaveBeenCalledWith('/portal');
  });
});
