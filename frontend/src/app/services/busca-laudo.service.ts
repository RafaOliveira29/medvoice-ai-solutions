import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { AlvoDaBusca, RespostaDaBusca, RespostaDaBuscaDeExames } from '../models/busca-laudo.model';

export const LIMITE_DA_BUSCA = 20;

export interface BuscaLembrada {
  termo: string;
  alvo: AlvoDaBusca;
}

interface BuscaLembradaDaConta extends BuscaLembrada {
  usuarioId: number;
}

const NADA_LEMBRADO: BuscaLembrada = { termo: '', alvo: 'laudos' };

@Injectable({
  providedIn: 'root'
})
export class BuscaLaudoService extends BaseService {
  // Só em memória: termo clínico não vai para a URL da tela, porque ficaria no histórico de um computador compartilhado.
  private lembrada: BuscaLembradaDaConta | null = null;

  constructor(http: HttpClient) {
    super(http);
  }

  buscar(termo: string): Observable<RespostaDaBusca> {
    return this.http.get<RespostaDaBusca>(`${this.apiUrl}/consultations/busca`, { params: parametros(termo) });
  }

  buscarExames(termo: string): Observable<RespostaDaBuscaDeExames> {
    return this.http.get<RespostaDaBuscaDeExames>(`${this.apiUrl}/exam-results/busca`, { params: parametros(termo) });
  }

  lembrar(usuarioId: number, busca: BuscaLembrada): void {
    this.lembrada = { usuarioId, ...busca };
  }

  esquecer(): void {
    this.lembrada = null;
  }

  lembrado(usuarioId: number): BuscaLembrada {
    if (this.lembrada?.usuarioId !== usuarioId) return NADA_LEMBRADO;
    return { termo: this.lembrada.termo, alvo: this.lembrada.alvo };
  }
}

function parametros(termo: string): HttpParams {
  return new HttpParams().set('termo', termo).set('limit', LIMITE_DA_BUSCA).set('offset', 0);
}
