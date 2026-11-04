import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BaseService } from './base.service';
import { Consultation, NovaConsulta, NovoLaudoImportado } from '../models/consultation.model';
import { semRedirecionarEm401 } from '../interceptors/contexto-http';
import { Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class ConsultationService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  getPatientConsultations(patientId: number): Observable<Consultation[]> {
    return this.http.get<Consultation[]>(`${this.apiUrl}/patients/${patientId}/consultations`);
  }

  createConsultation(consultation: NovaConsulta): Observable<Consultation> {
    return this.http.post<Consultation>(`${this.apiUrl}/consultations/`, consultation, { context: semRedirecionarEm401() });
  }

  importarLaudo(pacienteId: number, laudo: NovoLaudoImportado): Observable<Consultation> {
    return this.http.post<Consultation>(`${this.apiUrl}/patients/${pacienteId}/consultations/import`, laudo, { context: semRedirecionarEm401() });
  }

  uploadConsultationAudio(consultationId: number, audioBlob: Blob): Observable<Consultation> {
    const formData = new FormData();
    formData.append('file', audioBlob, 'audio.webm');
    return this.http.post<Consultation>(`${this.apiUrl}/consultations/${consultationId}/audio`, formData, { context: semRedirecionarEm401() });
  }

  getConsultation(id: number): Observable<Consultation> {
    return this.http.get<Consultation>(`${this.apiUrl}/consultations/${id}`);
  }

  updateConsultation(id: number, data: Partial<Consultation> & { prescription_ids?: number[] }): Observable<Consultation> {
    return this.http.put<Consultation>(`${this.apiUrl}/consultations/${id}`, data, { context: semRedirecionarEm401() });
  }
}
