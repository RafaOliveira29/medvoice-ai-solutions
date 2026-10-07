import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { Papel } from '../models/enums';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.logado() || router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

export function papelGuard(...papeis: Papel[]): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const papel = auth.papel();
    if (papel === null) {
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    }
    return papeis.includes(papel) || router.createUrlTree(['/sem-acesso']);
  };
}

export const publicOnlyGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return !auth.logado() || router.createUrlTree(['/']);
};
