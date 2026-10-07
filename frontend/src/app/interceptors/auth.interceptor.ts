import { HttpContextToken, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { environment } from '../../environments/environment';

export const REDIRECIONAR_EM_401 = new HttpContextToken<boolean>(() => true);

const ROTAS_PUBLICAS: ReadonlyArray<{ metodo: string; caminho: string }> = [
  { metodo: 'POST', caminho: '/auth/login' }
];

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const caminho = caminhoNaApi(req.url);
  if (caminho === null) return next(req);

  const auth = inject(AuthService);
  const router = inject(Router);
  const publica = ROTAS_PUBLICAS.some(rota => rota.metodo === req.method && rota.caminho === caminho);
  const token = auth.token();
  const pedido = !publica && token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(pedido).pipe(
    catchError((erro: unknown) => {
      if (!publica && erro instanceof HttpErrorResponse && erro.status === 401) {
        auth.limparSessao();
        if (req.context.get(REDIRECIONAR_EM_401) && router.url.split('?')[0] !== '/login') {
          router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
        }
      }
      return throwError(() => erro);
    })
  );
};

function caminhoNaApi(url: string): string | null {
  if (!url.startsWith(`${environment.apiUrl}/`)) return null;
  return url.slice(environment.apiUrl.length).split('?')[0];
}
