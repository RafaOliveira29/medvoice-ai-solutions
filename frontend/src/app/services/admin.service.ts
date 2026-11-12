import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { Painel } from '../models/admin.model';

@Injectable({
  providedIn: 'root'
})
export class AdminService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  painel(): Observable<Painel> {
    return this.http.get<Painel>(`${this.apiUrl}/admin/painel`);
  }
}
