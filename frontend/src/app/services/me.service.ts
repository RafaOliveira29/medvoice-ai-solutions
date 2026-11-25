import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { AtualizacaoDoCadastro, MeuCadastro, MeuPedidoDeExame, MeuResultadoDeExame, MinhaConsulta } from '../models/me.model';
import { EnvioDeResultado } from '../models/exam.model';
import { formularioDoResultado } from '../utils/arquivo-pdf';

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

  atualizarCadastro(cadastro: AtualizacaoDoCadastro): Observable<MeuCadastro> {
    return this.http.put<MeuCadastro>(`${this.apiUrl}/me/patient`, cadastro);
  }

  minhasConsultas(): Observable<MinhaConsulta[]> {
    return this.http.get<MinhaConsulta[]>(`${this.apiUrl}/me/consultations`);
  }

  meusPedidos(): Observable<MeuPedidoDeExame[]> {
    return this.http.get<MeuPedidoDeExame[]>(`${this.apiUrl}/me/exam-requests`);
  }

  meusResultados(): Observable<MeuResultadoDeExame[]> {
    return this.http.get<MeuResultadoDeExame[]>(`${this.apiUrl}/me/exam-results`);
  }

  enviarResultado(envio: EnvioDeResultado): Observable<MeuResultadoDeExame> {
    return this.http.post<MeuResultadoDeExame>(`${this.apiUrl}/me/exam-results`, formularioDoResultado(envio));
  }

  arquivoDoResultado(id: number): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/me/exam-results/${id}/arquivo`, { responseType: 'blob' });
  }

  excluirResultado(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/me/exam-results/${id}`);
  }
}

// No portal, o 403 só acontece com a conta de paciente que ainda não foi ligada a uma ficha.
export function semProntuario(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status === 403;
}
