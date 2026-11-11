import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { ExamRequest } from '../models/exam.model';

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
}
