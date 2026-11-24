import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { AuthService } from './auth.service';
import { Appointment, ResumoDaAgenda, StatusPorAcao } from '../models/appointment.model';
import { StatusAgendamento } from '../models/enums';

export const LIMITE_DA_LISTA_DO_PACIENTE = 50;

interface FiltroComum {
  medicoId?: number | null;
  situacoes?: readonly StatusAgendamento[];
}

// Sem paciente o período é obrigatório; com paciente vem todo o histórico, em páginas.
export type FiltroDaAgenda =
  | (FiltroComum & { tipo: 'periodo'; inicio: string; fim: string })
  | (FiltroComum & { tipo: 'paciente'; pacienteId: number; offset: number });

@Injectable({
  providedIn: 'root'
})
export class AppointmentService extends BaseService {
  private readonly auth = inject(AuthService);

  constructor(http: HttpClient) {
    super(http);
  }

  listar(filtro: FiltroDaAgenda): Observable<Appointment[]> {
    let params = new HttpParams();
    if (filtro.tipo === 'periodo') {
      params = params.set('data_inicio', filtro.inicio).set('data_fim', filtro.fim);
    }
    // O paciente lê só o que é dele pelo /me: médico e paciente nunca vão na URL dele, nem por engano de quem chama.
    if (this.auth.papel() !== 'paciente') {
      if (filtro.medicoId !== undefined && filtro.medicoId !== null) params = params.set('medico_id', filtro.medicoId);
      if (filtro.tipo === 'paciente') {
        params = params.set('paciente_id', filtro.pacienteId).set('limit', LIMITE_DA_LISTA_DO_PACIENTE).set('offset', filtro.offset);
      }
    }
    for (const situacao of filtro.situacoes ?? []) {
      params = params.append('status', situacao);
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

  // Reagendar é só da recepção: sempre a rota da equipe, e o corpo leva só o início, porque médico e paciente não mudam.
  buscar(id: number): Observable<Appointment> {
    return this.http.get<Appointment>(`${this.apiUrl}/appointments/${id}`);
  }

  reagendar(id: number, inicio: string): Observable<Appointment> {
    return this.http.patch<Appointment>(`${this.apiUrl}/appointments/${id}/horario`, { inicio });
  }

  resumo(pacienteId: number): Observable<ResumoDaAgenda> {
    return this.http.get<ResumoDaAgenda>(`${this.apiUrl}/appointments/resumo`, { params: { paciente_id: pacienteId } });
  }

  // O paciente só lê e altera o que é dele pelo /me, sem id de paciente na URL.
  private base(): string {
    return this.auth.papel() === 'paciente' ? `${this.apiUrl}/me/appointments` : `${this.apiUrl}/appointments`;
  }
}
