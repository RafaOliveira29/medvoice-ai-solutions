import { Component, OnInit, signal, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { PatientService } from '../../services/patient.service';
import { AuthService } from '../../services/auth.service';
import { ResumoDaAgendaComponent } from '../../components/resumo-da-agenda/resumo-da-agenda.component';
import { detalheDoErro } from '../../utils/arquivo-pdf';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgxMaskDirective } from 'ngx-mask';
import { AccessLinkModalComponent } from '../../components/access-link-modal/access-link-modal.component';
import { Patient } from '../../models/patient.model';

@Component({
  selector: 'app-patient-form',
  standalone: true,
  imports: [CommonModule, RouterModule, ReactiveFormsModule, NgxMaskDirective, AccessLinkModalComponent, ResumoDaAgendaComponent],
  templateUrl: './patient-form.component.html',
  styleUrls: ['./patient-form.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PatientFormComponent implements OnInit {
  patientForm!: FormGroup;
  isSaving = signal<boolean>(false);
  isLoading = signal<boolean>(false);
  hasError = signal<boolean>(false);
  errorMessage = signal<string>('Ocorreu um erro ao tentar salvar o paciente. Verifique sua conexão e tente novamente.');
  showSuccessToast = signal<boolean>(false);
  patientId: number | null = null;
  isEditMode = signal<boolean>(false);
  pacienteSalvo = signal<Patient | null>(null);
  mostrarAcesso = signal<boolean>(false);
  confirmarExclusao = signal<boolean>(false);
  excluindo = signal<boolean>(false);
  erroDaExclusao = signal<string>('');
  exclusaoRecusada = signal<boolean>(false);

  private destroyRef = inject(DestroyRef);
  // o administrador cuida do cadastro sem tocar no acesso ao portal: vê a situação, não gera link, e pode excluir a ficha sem histórico
  readonly administrador = inject(AuthService).papel() === 'administrador';
  // O médico vê os contadores no perfil; aqui só a recepção, e o administrador nunca pede o resumo.
  readonly recepcao = inject(AuthService).papel() === 'recepcionista';

  constructor(
    private fb: FormBuilder,
    private patientService: PatientService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.patientForm = this.fb.group({
      name: ['', [Validators.required, Validators.minLength(3)]],
      age: [null, [Validators.min(0), Validators.max(150)]],
      gender: [''],
      phone: [''],
      email: ['', [Validators.email]],
      observations: ['']
    });

    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam) {
      this.patientId = +idParam;
      this.isEditMode.set(true);
      this.loadPatientData();
    }
  }

  loadPatientData(): void {
    if (!this.patientId) return;
    this.isLoading.set(true);

    this.patientService.getPatient(this.patientId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (patient) => {
          this.pacienteSalvo.set(patient);
          this.patientForm.patchValue({
            name: patient.name,
            age: patient.age,
            gender: patient.gender,
            phone: patient.phone,
            email: patient.email,
            observations: patient.observations
          });
          this.isLoading.set(false);
        },
        error: () => {
          this.hasError.set(true);
          this.errorMessage.set('Falha ao carregar dados do paciente para edição.');
          this.isLoading.set(false);
        }
      });
  }

  abrirExclusao(): void {
    this.erroDaExclusao.set('');
    this.exclusaoRecusada.set(false);
    this.confirmarExclusao.set(true);
  }

  cancelarExclusao(): void {
    if (this.excluindo()) return;
    this.confirmarExclusao.set(false);
  }

  excluirFicha(): void {
    if (!this.patientId || this.excluindo() || this.exclusaoRecusada()) return;
    this.excluindo.set(true);
    this.erroDaExclusao.set('');
    this.patientService.deletePatient(this.patientId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.excluindo.set(false);
          this.router.navigate(['/patients']);
        },
        error: (err: unknown) => {
          this.excluindo.set(false);
          // o 409 não muda com nova tentativa: a ficha tem histórico clínico, e o Excluir sai do modal
          this.exclusaoRecusada.set(err instanceof HttpErrorResponse && err.status === 409);
          this.erroDaExclusao.set(mensagemDaExclusao(err));
        }
      });
  }

  isFieldInvalid(field: string): boolean {
    const control = this.patientForm.get(field);
    return !!(control && control.invalid && (control.dirty || control.touched));
  }

  onSubmit(): void {
    if (this.patientForm.invalid) {
      this.patientForm.markAllAsTouched();
      return;
    }

    this.isSaving.set(true);
    this.hasError.set(false);

    const request$ = this.isEditMode() && this.patientId
      ? this.patientService.updatePatient(this.patientId, this.patientForm.value)
      : this.patientService.createPatient(this.patientForm.value);

    request$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (salvo) => {
          this.isSaving.set(false);
          this.showSuccessToast.set(true);
          // O paciente novo abre na edição, onde fica o "Gerar acesso": a recepcionista não vê o perfil.
          const destino = !this.isEditMode() && salvo.id !== undefined ? ['/patients/edit', salvo.id] : ['/patients'];
          setTimeout(() => {
            this.router.navigate(destino);
          }, 1500);
        },
        error: (err) => {
          console.error('Erro ao salvar paciente', err);
          this.isSaving.set(false);
          this.hasError.set(true);

          if (err.status === 422) {
            this.errorMessage.set('Dados inválidos. Verifique o formato do e-mail ou outros campos.');
          } else if (err.status === 409) {
            this.errorMessage.set('Já existe um paciente com este e-mail.');
          } else {
            this.errorMessage.set('Ocorreu um erro ao tentar salvar o paciente. Verifique sua conexão e tente novamente.');
          }
        }
      });
  }
}

function mensagemDaExclusao(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    const detalhe = detalheDoErro(err);
    if ((err.status === 409 || err.status === 400) && detalhe) return detalhe;
    if (err.status === 409) return 'A ficha tem histórico clínico e não pode ser excluída.';
    if (err.status === 404) return 'Esta ficha não existe mais.';
  }
  return 'Não foi possível excluir a ficha agora. Tente novamente.';
}
