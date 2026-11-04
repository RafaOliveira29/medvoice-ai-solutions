import { Component, OnInit, signal, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, catchError, of } from 'rxjs';
import { PrescriptionService } from '../../services/prescription.service';
import { ConsultationService } from '../../services/consultation.service';
import { AuthService } from '../../services/auth.service';
import { Consultation, ROTULO_STATUS_CONSULTA, ehImportado } from '../../models/consultation.model';
import { UsuarioSessao } from '../../models/auth.model';
import { SessionExpiredComponent } from '../../components/session-expired/session-expired.component';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-prescription-form',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, SessionExpiredComponent],
  templateUrl: './prescription-form.component.html',
  styleUrls: ['./prescription-form.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PrescriptionFormComponent implements OnInit {
  patientId!: number;
  prescriptionId: number | null = null;
  today = new Date();

  isEditMode = signal<boolean>(false);
  isLoading = signal<boolean>(true);
  isSaving = signal<boolean>(false);
  hasError = signal<boolean>(false);
  sessionExpired = signal<boolean>(false);
  saveNotice = signal<string | null>(null);

  form = {
    titulo: '',
    conteudo: ''
  };

  consultations = signal<Consultation[]>([]);
  selectedConsultationIds = signal<Set<number>>(new Set<number>());
  readonly statusLabels = ROTULO_STATUS_CONSULTA;
  readonly ehImportado = ehImportado;

  private destroyRef = inject(DestroyRef);
  private auth = inject(AuthService);
  private savingAccountId: number | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private prescriptionService: PrescriptionService,
    private consultationService: ConsultationService
  ) {}

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('id');
    const presParam = this.route.snapshot.paramMap.get('prescriptionId');
    if (idParam) this.patientId = +idParam;
    if (presParam) {
      this.prescriptionId = +presParam;
      this.isEditMode.set(true);
    }
    this.loadData();
  }

  loadData() {
    this.isLoading.set(true);
    this.hasError.set(false);

    forkJoin({
      consultations: this.consultationService.getPatientConsultations(this.patientId).pipe(
        catchError(() => of([] as Consultation[]))
      ),
      prescription: this.prescriptionId
        ? this.prescriptionService.getPrescription(this.prescriptionId)
        : of(null)
    })
    .pipe(takeUntilDestroyed(this.destroyRef))
    .subscribe({
      next: (data) => {
        const laudosValidos = (data.consultations || [])
          .filter(c => c.status !== 'erro_processamento');
        this.consultations.set(laudosValidos);
        if (data.prescription) {
          this.form.titulo = data.prescription.titulo;
          this.form.conteudo = data.prescription.conteudo;
          const linked = (data.prescription.consultas || [])
            .map(c => c.id!)
            .filter(id => id != null);
          this.selectedConsultationIds.set(new Set<number>(linked));
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.hasError.set(true);
        this.isLoading.set(false);
      }
    });
  }

  laudoTitulo(cons: Consultation): string {
    if (ehImportado(cons) && cons.titulo) return cons.titulo;
    const queixa = this.extractQueixa(cons.laudo);
    if (queixa) {
      const words = queixa.split(/\s+/).filter(w => w.length > 0);
      if (words.length > 0) {
        const titulo = words.slice(0, 3).join(' ');
        return words.length > 3 ? `${titulo}…` : titulo;
      }
    }
    return `Consulta #${cons.id}`;
  }

  private extractQueixa(laudo?: string): string {
    if (!laudo) return '';
    const sections = laudo.split('### ');
    for (const section of sections) {
      if (section.trim() === '') continue;
      const lines = section.split('\n');
      const title = lines[0].trim().toLowerCase();
      if (title.includes('queixa')) {
        return lines.slice(1).join('\n').trim();
      }
    }
    return '';
  }

  isConsultationSelected(id: number): boolean {
    return this.selectedConsultationIds().has(id);
  }

  toggleConsultation(id: number) {
    const next = new Set(this.selectedConsultationIds());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.selectedConsultationIds.set(next);
  }

  canSave(): boolean {
    return this.form.titulo.trim().length >= 2 && this.form.conteudo.trim().length >= 1;
  }

  save() {
    if (!this.canSave()) return;
    this.isSaving.set(true);
    this.sessionExpired.set(false);
    this.saveNotice.set(null);
    this.savingAccountId = this.auth.usuario()?.id ?? null;

    const consultation_ids = Array.from(this.selectedConsultationIds());

    const request$ = this.prescriptionId
      ? this.prescriptionService.updatePrescription(this.prescriptionId, {
          titulo: this.form.titulo.trim(),
          conteudo: this.form.conteudo.trim(),
          consultation_ids
        })
      : this.prescriptionService.createPrescription({
          paciente_id: this.patientId,
          titulo: this.form.titulo.trim(),
          conteudo: this.form.conteudo.trim(),
          consultation_ids
        });

    request$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.router.navigate(['/patients', this.patientId]);
        },
        error: (err: unknown) => {
          console.error(err);
          this.isSaving.set(false);
          if (err instanceof HttpErrorResponse && err.status === 401) {
            this.sessionExpired.set(true);
            return;
          }
          alert('Não foi possível salvar a receita. Verifique os dados e tente novamente.');
        }
      });
  }

  // Só a mesma conta salva sozinha: a receita nova é registrada em nome do médico da sessão.
  resumeAfterLogin(usuario: UsuarioSessao): void {
    this.sessionExpired.set(false);
    if (usuario.id === this.savingAccountId) {
      this.save();
      return;
    }
    this.saveNotice.set('Você entrou com outra conta. A receita continua na tela: confira e clique em "Salvar Receita".');
  }

  goBack() {
    this.router.navigate(['/patients', this.patientId]);
  }

  printPrescription() {
    window.print();
  }
}
