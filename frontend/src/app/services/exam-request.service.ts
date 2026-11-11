import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { EdicaoDoPedido, ExamRequest, NovoPedido } from '../models/exam.model';
import { semRedirecionarEm401 } from '../interceptors/contexto-http';

@Injectable({
  providedIn: 'root'
})
export class ExamRequestService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  doPaciente(pacienteId: number): Observable<ExamRequest[]> {
    return this.http.get<ExamRequest[]>(`${this.apiUrl}/patients/${pacienteId}/exam-requests`);
  }

  ver(id: number): Observable<ExamRequest> {
    return this.http.get<ExamRequest>(`${this.apiUrl}/exam-requests/${id}`);
  }

  criar(pedido: NovoPedido): Observable<ExamRequest> {
    return this.http.post<ExamRequest>(`${this.apiUrl}/exam-requests`, pedido, { context: semRedirecionarEm401() });
  }

  editar(id: number, pedido: EdicaoDoPedido): Observable<ExamRequest> {
    return this.http.put<ExamRequest>(`${this.apiUrl}/exam-requests/${id}`, pedido, { context: semRedirecionarEm401() });
  }

  excluir(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/exam-requests/${id}`);
  }
}
