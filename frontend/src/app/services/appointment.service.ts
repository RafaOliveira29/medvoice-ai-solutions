import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { AuthService } from './auth.service';
import { Appointment, StatusPorAcao } from '../models/appointment.model';

@Injectable({
  providedIn: 'root'
})
export class AppointmentService extends BaseService {
  private readonly auth = inject(AuthService);

  constructor(http: HttpClient) {
    super(http);
  }

  listar(dataInicio: string, dataFim: string, medicoId: number | null = null): Observable<Appointment[]> {
    let params = new HttpParams().set('data_inicio', dataInicio).set('data_fim', dataFim);
    if (medicoId !== null) {
      params = params.set('medico_id', medicoId);
    }
    return this.http.get<Appointment[]>(this.base(), { params });
  }

  agendar(medicoId: number, inicio: string, pacienteId: number | null = null): Observable<Appointment> {
    const corpo = this.auth.papel() === 'paciente'
      ? { medico_id: medicoId, inicio }
      : { medico_id: medicoId, paciente_id: pacienteId, inicio };
    return this.http.post<Appointment>(this.base(), corpo);
  }

  mudarStatus(id: number, status: StatusPorAcao): Observable<Appointment> {
    return this.http.patch<Appointment>(`${this.base()}/${id}/status`, { status });
  }

  // O paciente só lê e altera o que é dele pelo /me, sem id de paciente na URL.
  private base(): string {
    return this.auth.papel() === 'paciente' ? `${this.apiUrl}/me/appointments` : `${this.apiUrl}/appointments`;
  }
}
