import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import { BaseService } from './base.service';
import { AuthService } from './auth.service';
import { LoginResponse, UsuarioSessao } from '../models/auth.model';
import { CadastroDoPaciente, OnboardingResponse, PrimeiroAcesso } from '../models/onboarding.model';
import { comTokenDeOnboarding } from '../interceptors/contexto-http';

@Injectable({
  providedIn: 'root'
})
export class OnboardingService extends BaseService {
  private auth = inject(AuthService);

  constructor(http: HttpClient) {
    super(http);
  }

  espiar(token: string): Observable<PrimeiroAcesso> {
    return this.http.get<PrimeiroAcesso>(`${this.apiUrl}/auth/primeiro-acesso/${encodeURIComponent(token)}`);
  }

  iniciar(token: string): Observable<OnboardingResponse> {
    return this.http.post<OnboardingResponse>(`${this.apiUrl}/auth/patient-access`, { token });
  }

  completarCadastro(tokenDeOnboarding: string, cadastro: CadastroDoPaciente): Observable<void> {
    return this.http.put<void>(`${this.apiUrl}/auth/completar-cadastro`, cadastro, {
      context: comTokenDeOnboarding(tokenDeOnboarding)
    });
  }

  definirSenha(tokenDeOnboarding: string, novaSenha: string): Observable<UsuarioSessao> {
    return this.http.post<LoginResponse>(`${this.apiUrl}/auth/definir-senha`, { nova_senha: novaSenha }, {
      context: comTokenDeOnboarding(tokenDeOnboarding)
    }).pipe(
      tap(resposta => this.auth.iniciarSessao(resposta)),
      map(resposta => resposta.usuario)
    );
  }
}
