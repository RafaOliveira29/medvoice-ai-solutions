import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { LinkDeAcesso } from '../models/access-link.model';

@Injectable({
  providedIn: 'root'
})
export class AccessLinkService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  gerar(patientId: number): Observable<LinkDeAcesso> {
    return this.http.post<LinkDeAcesso>(`${this.apiUrl}/patients/${patientId}/access-link`, null);
  }
}
