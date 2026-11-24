import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { AtualizacaoDoPerfil, Perfil } from '../models/perfil.model';

@Injectable({
  providedIn: 'root'
})
export class PerfilService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  meuPerfil(): Observable<Perfil> {
    return this.http.get<Perfil>(`${this.apiUrl}/perfil`);
  }

  atualizar(dados: AtualizacaoDoPerfil): Observable<Perfil> {
    return this.http.put<Perfil>(`${this.apiUrl}/perfil`, dados);
  }
}
