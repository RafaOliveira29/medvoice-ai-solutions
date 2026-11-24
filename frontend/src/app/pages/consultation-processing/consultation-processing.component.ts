import { Component, OnInit, OnDestroy, signal, computed, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ConsultationService } from '../../services/consultation.service';
import { textoDaCausaDoErro } from '../../models/consultation.model';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ORIGEM_AGENDA, veioDaAgenda } from '../../utils/atendimento';

interface ProcessStep {
  label: string;
  status: 'pending' | 'active' | 'completed';
}

export type ProcessingError = 'REPORT_FAILED' | 'TIMED_OUT' | 'CONNECTION';

@Component({
  selector: 'app-consultation-processing',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './consultation-processing.component.html',
  styleUrls: ['./consultation-processing.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConsultationProcessingComponent implements OnInit, OnDestroy {
  private static readonly POLL_INTERVAL_MS = 2000;
  private static readonly MAX_ATTEMPTS = 90;

  patientId!: number;
  consultationId!: number;
  error = signal<ProcessingError | null>(null);
  causaDoErro = signal<string>('');
  hasError = computed(() => this.error() !== null);
  voltaParaAgenda = signal<boolean>(false);

  steps = signal<ProcessStep[]>([
    { label: 'Transcrevendo áudio', status: 'active' },
    { label: 'Estruturando informações clínicas', status: 'pending' },
    { label: 'Finalizando laudo médico', status: 'pending' }
  ]);

  private timers: ReturnType<typeof setTimeout>[] = [];
  private pollInterval: ReturnType<typeof setInterval> | undefined;
  private attempts = 0;
  private destroyRef = inject(DestroyRef);

  constructor(private route: ActivatedRoute, private router: Router, private consultationService: ConsultationService) {}

  ngOnInit(): void {
    this.voltaParaAgenda.set(veioDaAgenda(this.route.snapshot.queryParamMap.get('origem')));
    const idParam = this.route.snapshot.paramMap.get('id');
    const consIdParam = this.route.snapshot.paramMap.get('consultationId');
    if (idParam && consIdParam) {
      this.patientId = +idParam;
      this.consultationId = +consIdParam;
      this.pollBackendStatus();
    } else {
      this.error.set('REPORT_FAILED');
    }
  }

  ngOnDestroy(): void {
    this.stopPolling();
  }

  private pollBackendStatus() {
    this.attempts = 0;
    this.pollInterval = setInterval(() => {
      if (this.attempts >= ConsultationProcessingComponent.MAX_ATTEMPTS) {
        this.stopPolling();
        this.error.set('TIMED_OUT');
        return;
      }
      this.attempts++;

      this.consultationService.acompanharProcessamento(this.consultationId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (consultation) => {
          if (consultation.status === 'processando') {
            this.steps.update(steps => {
              if (steps[0].status === 'active') {
                steps[0].status = 'completed';
                steps[1].status = 'active';
              } else if (steps[1].status === 'active' && Math.random() > 0.5) {
                steps[1].status = 'completed';
                steps[2].status = 'active';
              }
              return [...steps];
            });
          } else if (consultation.status === 'finalizada') {
            this.stopPolling();
            this.steps.update(steps => {
              steps[0].status = 'completed';
              steps[1].status = 'completed';
              steps[2].status = 'completed';
              return [...steps];
            });
            setTimeout(() => this.irParaOLaudo(), 800);
          } else if (consultation.status === 'erro_processamento') {
            this.stopPolling();
            this.causaDoErro.set(textoDaCausaDoErro(consultation.erro_detalhe));
            this.error.set('REPORT_FAILED');
          }
        },
        error: (err: unknown) => {
          console.error(err);
          this.stopPolling();
          // No 401 o interceptor já levou para /login com o returnUrl desta tela: não é falha do laudo.
          if (err instanceof HttpErrorResponse && err.status === 401) return;
          this.error.set('CONNECTION');
        }
      });
    }, ConsultationProcessingComponent.POLL_INTERVAL_MS);
  }

  private stopPolling(): void {
    if (this.pollInterval !== undefined) {
      clearInterval(this.pollInterval);
      this.pollInterval = undefined;
    }
  }

  private irParaOLaudo(): void {
    const laudo = ['/patients', this.patientId, 'consultations', this.consultationId, 'report'];
    if (this.voltaParaAgenda()) {
      this.router.navigate(laudo, { queryParams: ORIGEM_AGENDA });
    } else {
      this.router.navigate(laudo);
    }
  }

  voltar(): void {
    this.router.navigate(this.voltaParaAgenda() ? ['/agenda'] : ['/patients', this.patientId]);
  }

  retry() {
    this.error.set(null);
    this.steps.set([
      { label: 'Transcrevendo áudio', status: 'active' },
      { label: 'Estruturando informações clínicas', status: 'pending' },
      { label: 'Finalizando laudo médico', status: 'pending' }
    ]);
    this.pollBackendStatus();
  }
}
