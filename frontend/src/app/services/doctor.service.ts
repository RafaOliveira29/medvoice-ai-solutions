import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { Medico } from '../models/doctor.model';

@Injectable({
  providedIn: 'root'
})
export class DoctorService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  listar(): Observable<Medico[]> {
    return this.http.get<Medico[]>(`${this.apiUrl}/doctors`);
  }
}
