import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BaseService } from './base.service';
import { DadosDaReceita, Prescription } from '../models/prescription.model';
import { semRedirecionarEm401 } from '../interceptors/contexto-http';
import { Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class PrescriptionService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  getPatientPrescriptions(patientId: number): Observable<Prescription[]> {
    return this.http.get<Prescription[]>(`${this.apiUrl}/patients/${patientId}/prescriptions`);
  }

  getConsultationPrescriptions(consultationId: number): Observable<Prescription[]> {
    return this.http.get<Prescription[]>(`${this.apiUrl}/consultations/${consultationId}/prescriptions`);
  }

  getPrescription(id: number): Observable<Prescription> {
    return this.http.get<Prescription>(`${this.apiUrl}/prescriptions/${id}`);
  }

  createPrescription(data: DadosDaReceita & { paciente_id: number }): Observable<Prescription> {
    return this.http.post<Prescription>(`${this.apiUrl}/prescriptions/`, data, { context: semRedirecionarEm401() });
  }

  updatePrescription(id: number, data: DadosDaReceita): Observable<Prescription> {
    return this.http.put<Prescription>(`${this.apiUrl}/prescriptions/${id}`, data, { context: semRedirecionarEm401() });
  }

  deletePrescription(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/prescriptions/${id}`);
  }
}
