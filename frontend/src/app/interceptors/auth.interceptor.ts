import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { REDIRECIONAR_EM_401, TOKEN_DE_ONBOARDING } from './contexto-http';
import { environment } from '../../environments/environment';

interface RotaPublica {
  metodo: string;
  caminho: string;
  prefixo?: boolean;
}

const ROTAS_PUBLICAS: ReadonlyArray<RotaPublica> = [
  { metodo: 'POST', caminho: '/auth/login' },
  { metodo: 'POST', caminho: '/auth/patient-access' },
  { metodo: 'GET', caminho: '/auth/primeiro-acesso/', prefixo: true },
  { metodo: 'POST', caminho: '/auth/redefinir-senha/', prefixo: true }
];

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const caminho = caminhoNaApi(req.url);
  if (caminho === null) return next(req);

  const auth = inject(AuthService);
  const router = inject(Router);
  const publica = ROTAS_PUBLICAS.some(rota => rota.metodo === req.method && casaCom(rota, caminho));
  const tokenDeOnboarding = req.context.get(TOKEN_DE_ONBOARDING);
  // O 401 com o token de onboarding é do link do paciente, não da sessão: quem trata é a tela do primeiro acesso.
  const usaSessao = !publica && tokenDeOnboarding === null;
  const token = publica ? null : tokenDeOnboarding ?? auth.token();
  const pedido = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(pedido).pipe(
    catchError((erro: unknown) => {
      if (usaSessao && erro instanceof HttpErrorResponse && erro.status === 401) {
        auth.limparSessao();
        if (req.context.get(REDIRECIONAR_EM_401) && router.url.split('?')[0] !== '/login') {
          router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
        }
      }
      return throwError(() => erro);
    })
  );
};

function casaCom(rota: RotaPublica, caminho: string): boolean {
  return rota.prefixo ? caminho.startsWith(rota.caminho) : caminho === rota.caminho;
}

function caminhoNaApi(url: string): string | null {
  if (!url.startsWith(`${environment.apiUrl}/`)) return null;
  return url.slice(environment.apiUrl.length).split('?')[0];
}
