import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { BaseService } from './base.service';
import { PaginaDePacientes, Patient } from '../models/patient.model';
import { Consultation } from '../models/consultation.model';
import { Observable } from 'rxjs';

export const LIMITE_DA_LISTA = 20;

// A API aceita de 1 a 100 por página.
export const OPCOES_POR_PAGINA: readonly number[] = [10, 20, 50, 100];
export const TERMO_MAXIMO_DA_LISTA = 100;

@Injectable({
  providedIn: 'root'
})
export class PatientService extends BaseService {

  constructor(http: HttpClient) {
    super(http);
  }

  getPatients(): Observable<Patient[]> {
    return this.http.get<Patient[]>(`${this.apiUrl}/patients`);
  }

  buscarPacientes(termo: string, offset: number, limite: number = LIMITE_DA_LISTA): Observable<PaginaDePacientes> {
    let params = new HttpParams().set('limit', limite).set('offset', offset);
    if (termo) {
      params = params.set('termo', termo);
    }
    return this.http.get<PaginaDePacientes>(`${this.apiUrl}/patients/busca`, { params });
  }

  getPatient(id: number): Observable<Patient> {
    return this.http.get<Patient>(`${this.apiUrl}/patients/${id}`);
  }

  createPatient(patient: Patient): Observable<Patient> {
    return this.http.post<Patient>(`${this.apiUrl}/patients`, patient);
  }

  updatePatient(id: number, patient: Patient): Observable<Patient> {
    return this.http.put<Patient>(`${this.apiUrl}/patients/${id}`, patient);
  }

  deletePatient(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/patients/${id}`);
  }

}
