import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { EnvioDeResultado, ExamResult } from '../models/exam.model';
import { formularioDoResultado } from '../utils/arquivo-pdf';

@Injectable({
  providedIn: 'root'
})
export class ExamResultService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  doPaciente(pacienteId: number): Observable<ExamResult[]> {
    return this.http.get<ExamResult[]>(`${this.apiUrl}/patients/${pacienteId}/exam-results`);
  }

  anexar(pacienteId: number, envio: EnvioDeResultado): Observable<ExamResult> {
    return this.http.post<ExamResult>(`${this.apiUrl}/patients/${pacienteId}/exam-results`, formularioDoResultado(envio));
  }

  arquivo(id: number): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/exam-results/${id}/arquivo`, { responseType: 'blob' });
  }

  excluir(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/exam-results/${id}`);
  }
}
