import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { MeuCadastro, MinhaConsulta } from '../models/me.model';
import { CadastroDoPaciente } from '../models/onboarding.model';

export const MENSAGEM_SEM_PRONTUARIO = 'Sua conta ainda não está ligada a um prontuário. Fale com a recepção.';

@Injectable({
  providedIn: 'root'
})
export class MeService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  meuCadastro(): Observable<MeuCadastro> {
    return this.http.get<MeuCadastro>(`${this.apiUrl}/me/patient`);
  }

  atualizarCadastro(cadastro: CadastroDoPaciente): Observable<MeuCadastro> {
    return this.http.put<MeuCadastro>(`${this.apiUrl}/me/patient`, cadastro);
  }

  minhasConsultas(): Observable<MinhaConsulta[]> {
    return this.http.get<MinhaConsulta[]>(`${this.apiUrl}/me/consultations`);
  }
}

// No portal, o 403 só acontece com a conta de paciente que ainda não foi ligada a uma ficha.
export function semProntuario(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status === 403;
}
