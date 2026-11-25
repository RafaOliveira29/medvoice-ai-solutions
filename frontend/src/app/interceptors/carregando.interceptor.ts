import { inject } from '@angular/core';
import { HttpInterceptorFn } from '@angular/common/http';
import { finalize } from 'rxjs';
import { CarregandoService } from '../services/carregando.service';
import { MOSTRAR_CARREGANDO } from './contexto-http';

// O finalize desconta no sucesso, no erro e no cancelamento (switchMap, takeUntilDestroyed): a barra nunca fica presa.
export const carregandoInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.context.get(MOSTRAR_CARREGANDO)) return next(req);
  const carregando = inject(CarregandoService);
  carregando.comecar();
  return next(req).pipe(finalize(() => carregando.terminar()));
};
