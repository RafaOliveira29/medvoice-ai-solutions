import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  it.each([
    ['/patients/3/consultations/9/process', '/patients/3/consultations/9/process'],
    [null, '/'],
    ['//exemplo.com', '/'],
    ['/\\exemplo.com', '/'],
    ['https://exemplo.com', '/']
  ])('depois do login, returnUrl %s leva a %s', (returnUrl, destino) => {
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

    expect(router.navigateByUrl).toHaveBeenCalledWith(destino);
  });
});
