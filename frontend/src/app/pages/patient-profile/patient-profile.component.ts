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
import { ExamesDoPacienteComponent } from '../../components/exames-do-paciente/exames-do-paciente.component';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

export type Aba = 'historico' | 'receituario' | 'exames';

export const ABAS: ReadonlyArray<{ valor: Aba; rotulo: string }> = [
  { valor: 'historico', rotulo: 'Histórico clínico' },
  { valor: 'receituario', rotulo: 'Receituário' },
  { valor: 'exames', rotulo: 'Exames' }
];

@Component({
  selector: 'app-patient-profile',
  standalone: true,
  imports: [CommonModule, RouterModule, ConsultationCardComponent, ExamesDoPacienteComponent],
  templateUrl: './patient-profile.component.html',
  styleUrls: ['./patient-profile.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PatientProfileComponent implements OnInit {
  patientId!: number;
  patient = signal<Patient | null>(null);
  consultations = signal<Consultation[]>([]);
  prescriptions = signal<Prescription[]>([]);

  readonly abas = ABAS;
  aba = signal<Aba>('historico');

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
    this.aba.set(this.abaPedida());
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

  escolherAba(aba: Aba): void {
    if (aba === this.aba()) return;
    this.aba.set(aba);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { aba }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  // Setas, Home e End trocam de aba e levam o foco junto, como pede o padrão de abas da WAI-ARIA.
  aoTeclarNaAba(evento: KeyboardEvent): void {
    const atual = ABAS.findIndex(opcao => opcao.valor === this.aba());
    const destino = indiceDestino(evento.key, atual, ABAS.length);
    if (destino === null) return;
    evento.preventDefault();
    this.escolherAba(ABAS[destino].valor);
    const lista = (evento.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    lista?.item(destino)?.focus();
  }

  private abaPedida(): Aba {
    const pedida = this.route.snapshot.queryParamMap.get('aba');
    return ABAS.find(opcao => opcao.valor === pedida)?.valor ?? 'historico';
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

function indiceDestino(tecla: string, atual: number, total: number): number | null {
  switch (tecla) {
    case 'ArrowRight': return (atual + 1) % total;
    case 'ArrowLeft': return (atual - 1 + total) % total;
    case 'Home': return 0;
    case 'End': return total - 1;
    default: return null;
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
