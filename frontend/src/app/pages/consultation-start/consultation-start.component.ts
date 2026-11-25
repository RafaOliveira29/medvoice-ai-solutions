import { Component, OnInit, signal, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { PatientService } from '../../services/patient.service';
import { ConsultationService } from '../../services/consultation.service';
import { Patient } from '../../models/patient.model';
import { NovaConsulta } from '../../models/consultation.model';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ESCREVER_A_MAO, ORIGEM_AGENDA, idDoAgendamento } from '../../utils/atendimento';
import { SessionExpiredComponent } from '../../components/session-expired/session-expired.component';

export const FALHA_AO_CRIAR = 'Não foi possível abrir o laudo. Tente novamente.';
export const RECUSA_DO_AGENDAMENTO = 'Não foi possível ligar o laudo a este agendamento.';

@Component({
  selector: 'app-consultation-start',
  standalone: true,
  imports: [CommonModule, RouterModule, SessionExpiredComponent],
  templateUrl: './consultation-start.component.html',
  styleUrls: ['./consultation-start.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConsultationStartComponent implements OnInit {
  patientId!: number;
  patient = signal<Patient | null>(null);

  isLoading = signal<boolean>(true);
  hasError = signal<boolean>(false);
  isStarting = signal<boolean>(false);
  appointmentId = signal<number | null>(null);
  criandoLaudoAMao = signal<boolean>(false);
  erroDoLaudoAMao = signal<string | null>(null);
  sessaoExpirada = signal<boolean>(false);

  private destroyRef = inject(DestroyRef);
  private consultas = inject(ConsultationService);

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private patientService: PatientService
  ) {}

  ngOnInit(): void {
    this.appointmentId.set(idDoAgendamento(this.route.snapshot.queryParamMap.get('appointment_id')));
    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam) {
      this.patientId = +idParam;
      this.loadPatientData();
    } else {
      this.hasError.set(true);
      this.isLoading.set(false);
    }
  }

  loadPatientData() {
    this.isLoading.set(true);
    this.hasError.set(false);

    this.patientService.getPatient(this.patientId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
        this.patient.set(data);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Erro ao carregar paciente', err);
        this.hasError.set(true);
        this.isLoading.set(false);
      }
    });
  }

  startConsultation() {
    this.isStarting.set(true);
    const appointmentId = this.appointmentId();
    this.router.navigate(['/patients', this.patientId, 'consultations', 'record'], {
      queryParams: appointmentId === null ? {} : { appointment_id: appointmentId }
    });
  }

  escreverSemGravar(): void {
    this.criandoLaudoAMao.set(true);
    this.erroDoLaudoAMao.set(null);
    this.sessaoExpirada.set(false);
    const appointmentId = this.appointmentId();
    const nova: NovaConsulta = appointmentId === null
      ? { paciente_id: this.patientId }
      : { paciente_id: this.patientId, appointment_id: appointmentId };

    this.consultas.createConsultation(nova)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: consulta => {
          void this.router.navigate(['/patients', this.patientId, 'consultations', consulta.id, 'report'], {
            queryParams: appointmentId === null ? ESCREVER_A_MAO : { ...ESCREVER_A_MAO, ...ORIGEM_AGENDA }
          });
        },
        error: (err: unknown) => {
          this.criandoLaudoAMao.set(false);
          if (err instanceof HttpErrorResponse && err.status === 401) {
            this.sessaoExpirada.set(true);
            return;
          }
          // Recusa do agendamento é definitiva: o médico decide pela agenda, não por um "tentar de novo" igual.
          if (err instanceof HttpErrorResponse && (err.status === 404 || err.status === 409) && appointmentId !== null) {
            const detalhe: unknown = err.error?.detail;
            this.erroDoLaudoAMao.set(typeof detalhe === 'string' ? detalhe : RECUSA_DO_AGENDAMENTO);
            return;
          }
          this.erroDoLaudoAMao.set(FALHA_AO_CRIAR);
        }
      });
  }
}
