import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { papelGuard } from './auth.guard';

// A recepcionista edita o cadastro, mas o perfil traz o histórico clínico: a linha da lista a leva à edição (E21).
export const perfilPacienteGuard: CanActivateFn = (route, state) => {
  if (inject(AuthService).papel() === 'recepcionista') {
    return inject(Router).createUrlTree(['/patients/edit', route.paramMap.get('id')]);
  }
  return papelGuard('medico')(route, state);
};
