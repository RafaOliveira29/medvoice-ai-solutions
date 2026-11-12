import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';

@Injectable({
  providedIn: 'root'
})
export class RedefinicaoDeSenhaService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  redefinir(token: string, novaSenha: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/auth/redefinir-senha/${encodeURIComponent(token)}`, { nova_senha: novaSenha });
  }
}
