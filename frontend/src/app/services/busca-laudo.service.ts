import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { RespostaDaBusca } from '../models/busca-laudo.model';

export const LIMITE_DA_BUSCA = 20;

interface BuscaLembrada {
  usuarioId: number;
  termo: string;
}

@Injectable({
  providedIn: 'root'
})
export class BuscaLaudoService extends BaseService {
  // Só em memória: termo clínico não vai para a URL da tela, porque ficaria no histórico de um computador compartilhado.
  private lembrada: BuscaLembrada | null = null;

  constructor(http: HttpClient) {
    super(http);
  }

  buscar(termo: string): Observable<RespostaDaBusca> {
    const params = new HttpParams().set('termo', termo).set('limit', LIMITE_DA_BUSCA).set('offset', 0);
    return this.http.get<RespostaDaBusca>(`${this.apiUrl}/consultations/busca`, { params });
  }

  lembrar(usuarioId: number, termo: string): void {
    this.lembrada = { usuarioId, termo };
  }

  termoLembrado(usuarioId: number): string {
    return this.lembrada?.usuarioId === usuarioId ? this.lembrada.termo : '';
  }
}
