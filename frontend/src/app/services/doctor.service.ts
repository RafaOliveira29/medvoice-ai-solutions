import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { HorarioLivre, Medico } from '../models/doctor.model';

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

  horariosLivres(medicoId: number, dia: string): Observable<HorarioLivre[]> {
    const params = new HttpParams().set('data', dia);
    return this.http.get<HorarioLivre[]>(`${this.apiUrl}/doctors/${medicoId}/free-slots`, { params });
  }
}
