import { Component, OnInit, signal, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterModule, Router } from '@angular/router';
import { PatientService } from '../../services/patient.service';
import { ConsultationService } from '../../services/consultation.service';
import { PrescriptionService } from '../../services/prescription.service';
import { Patient } from '../../models/patient.model';
import { Consultation } from '../../models/consultation.model';
import { Prescription } from '../../models/prescription.model';
import { forkJoin, catchError, of } from 'rxjs';
import { ConsultationCardComponent } from '../../components/consultation-card/consultation-card.component';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-patient-profile',
  standalone: true,
  imports: [CommonModule, RouterModule, ConsultationCardComponent],
  templateUrl: './patient-profile.component.html',
  styleUrls: ['./patient-profile.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PatientProfileComponent implements OnInit {
  patientId!: number;
  patient = signal<Patient | null>(null);
  consultations = signal<Consultation[]>([]);
  prescriptions = signal<Prescription[]>([]);

  isLoading = signal<boolean>(true);
  hasError = signal<boolean>(false);

  showDeleteConfirm = signal<boolean>(false);
  isDeleting = signal<boolean>(false);
  deleteError = signal<string>('');
  deleteRecusado = signal<boolean>(false);

  private destroyRef = inject(DestroyRef);

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private patientService: PatientService,
    private consultationService: ConsultationService,
    private prescriptionService: PrescriptionService
  ) {}

  ngOnInit(): void {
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

    forkJoin({
      patient: this.patientService.getPatient(this.patientId).pipe(
        catchError(err => {
          console.error('Erro ao carregar paciente', err);
          throw err;
        })
      ),
      consultations: this.consultationService.getPatientConsultations(this.patientId).pipe(
        catchError(err => {
          console.warn('Erro ao carregar consultas, retornando array vazio', err);
          return of([]);
        })
      ),
      prescriptions: this.prescriptionService.getPatientPrescriptions(this.patientId).pipe(
        catchError(err => {
          console.warn('Erro ao carregar receitas, retornando array vazio', err);
          return of([] as Prescription[]);
        })
      )
    })
    .pipe(takeUntilDestroyed(this.destroyRef))
    .subscribe({
      next: (data) => {
        this.patient.set(data.patient);
        this.consultations.set(data.consultations || []);
        this.prescriptions.set(data.prescriptions || []);
        this.isLoading.set(false);
      },
      error: () => {
        this.hasError.set(true);
        this.isLoading.set(false);
      }
    });
  }

  confirmDelete() {
    this.deleteError.set('');
    this.deleteRecusado.set(false);
    this.showDeleteConfirm.set(true);
  }

  cancelDelete() {
    this.showDeleteConfirm.set(false);
  }

  executeDelete() {
    this.isDeleting.set(true);
    this.deleteError.set('');
    this.patientService.deletePatient(this.patientId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isDeleting.set(false);
          this.router.navigate(['/patients']);
        },
        error: (err: unknown) => {
          this.isDeleting.set(false);
          // O 409 não muda com uma nova tentativa: o paciente tem histórico clínico, e o botão de excluir sai do modal.
          this.deleteRecusado.set(err instanceof HttpErrorResponse && err.status === 409);
          this.deleteError.set(mensagemDaExclusao(err));
        }
      });
  }
}

function mensagemDaExclusao(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 409) {
      const corpo: unknown = err.error;
      if (typeof corpo === 'object' && corpo !== null && 'detail' in corpo && typeof corpo.detail === 'string') {
        return corpo.detail;
      }
      return 'Paciente com histórico clínico não pode ser excluído';
    }
    if (err.status === 0) {
      return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    }
  }
  return 'Não foi possível excluir o paciente agora. Tente novamente.';
}
