import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { papelGuard } from './auth.guard';

// Recepção e administrador editam o cadastro, mas o perfil traz o histórico clínico: a linha da lista os leva à edição.
export const perfilPacienteGuard: CanActivateFn = (route, state) => {
  const papel = inject(AuthService).papel();
  if (papel === 'recepcionista' || papel === 'administrador') {
    return inject(Router).createUrlTree(['/patients/edit', route.paramMap.get('id')]);
  }
  return papelGuard('medico')(route, state);
};
