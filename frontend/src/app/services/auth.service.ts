import { Injectable, DestroyRef, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, catchError, map, of, tap, timeout } from 'rxjs';
import { BaseService } from './base.service';
import { LoginResponse, UsuarioSessao } from '../models/auth.model';
import { PAPEIS, Papel } from '../models/enums';
import { semRedirecionarEm401 } from '../interceptors/contexto-http';

interface Sessao {
  access_token: string;
  usuario: UsuarioSessao;
}

const ROTA_INICIAL_POR_PAPEL: Record<Papel, string> = {
  medico: '/agenda',
  recepcionista: '/agenda',
  paciente: '/portal',
  administrador: '/admin'
};

@Injectable({
  providedIn: 'root'
})
export class AuthService extends BaseService {
  private static readonly STORAGE_KEY = 'medvoice-sessao';
  private static readonly LOGOUT_TIMEOUT_MS = 5000;

  private readonly sessao = signal<Sessao | null>(this.lerSessaoGuardada());
  private destroyRef = inject(DestroyRef);

  readonly usuario = computed(() => this.sessao()?.usuario ?? null);
  readonly papel = computed(() => this.usuario()?.role ?? null);
  readonly logado = computed(() => this.sessao() !== null);

  constructor(http: HttpClient) {
    super(http);
  }

  token(): string | null {
    return this.sessao()?.access_token ?? null;
  }

  rotaInicial(): string {
    const papel = this.papel();
    return papel === null ? '/login' : ROTA_INICIAL_POR_PAPEL[papel];
  }

  login(email: string, senha: string): Observable<UsuarioSessao> {
    const body = new HttpParams().set('username', email).set('password', senha);
    const headers = new HttpHeaders({ 'Content-Type': 'application/x-www-form-urlencoded' });
    return this.http.post<LoginResponse>(`${this.apiUrl}/auth/login`, body, { headers }).pipe(
      tap(resposta => this.iniciarSessao(resposta)),
      map(resposta => resposta.usuario)
    );
  }

  trocarSenha(senhaAtual: string, novaSenha: string): Observable<void> {
    return this.http.post<LoginResponse>(`${this.apiUrl}/auth/senha`, { senha_atual: senhaAtual, nova_senha: novaSenha }).pipe(
      tap(resposta => this.iniciarSessao(resposta)),
      map(() => undefined)
    );
  }

  iniciarSessao(resposta: LoginResponse): void {
    this.guardarSessao({ access_token: resposta.access_token, usuario: resposta.usuario });
  }

  logout(): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/auth/logout`, null, { context: semRedirecionarEm401() }).pipe(
      timeout(AuthService.LOGOUT_TIMEOUT_MS),
      // Quem clicou em Sair sai desta aba mesmo se o servidor não confirmar (sessão já vencida, sem conexão ou travado).
      catchError(() => of(undefined)),
      map(() => this.limparSessao())
    );
  }

  revalidar(): void {
    const sessaoAtual = this.sessao();
    if (!sessaoAtual) return;

    this.http.get<UsuarioSessao>(`${this.apiUrl}/auth/me`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (usuario) => {
          if (this.sessao()?.access_token === sessaoAtual.access_token) {
            this.guardarSessao({ access_token: sessaoAtual.access_token, usuario });
          }
        },
        error: () => {}
      });
  }

  limparSessao(): void {
    this.sessao.set(null);
    try {
      sessionStorage.removeItem(AuthService.STORAGE_KEY);
    } catch {
    }
  }

  private guardarSessao(sessao: Sessao): void {
    this.sessao.set(sessao);
    try {
      sessionStorage.setItem(AuthService.STORAGE_KEY, JSON.stringify(sessao));
    } catch {
    }
  }

  private lerSessaoGuardada(): Sessao | null {
    try {
      const guardada = sessionStorage.getItem(AuthService.STORAGE_KEY);
      if (!guardada) return null;
      const valor: unknown = JSON.parse(guardada);
      return ehSessao(valor) ? valor : null;
    } catch {
      return null;
    }
  }
}

function ehSessao(valor: unknown): valor is Sessao {
  if (typeof valor !== 'object' || valor === null) return false;
  const { access_token, usuario } = valor as Record<string, unknown>;
  if (typeof access_token !== 'string' || typeof usuario !== 'object' || usuario === null) return false;
  const { id, name, role } = usuario as Record<string, unknown>;
  return typeof id === 'number' && typeof name === 'string' && (PAPEIS as readonly unknown[]).includes(role);
}
