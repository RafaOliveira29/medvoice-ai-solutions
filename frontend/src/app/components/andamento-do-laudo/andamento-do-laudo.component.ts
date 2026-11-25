import { ChangeDetectionStrategy, Component, DestroyRef, OnDestroy, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ConsultationService } from '../../services/consultation.service';
import { Consultation, textoDaCausaDoErro } from '../../models/consultation.model';

export type FalhaNoAndamento = 'REPORT_FAILED' | 'TIMED_OUT' | 'CONNECTION';

type SituacaoDaEtapa = 'pendente' | 'ativa' | 'concluida';

export const INTERVALO_DO_ANDAMENTO_MS = 2000;
export const MAXIMO_DE_CONSULTAS_DO_ANDAMENTO = 90;

@Component({
  selector: 'app-andamento-do-laudo',
  standalone: true,
  templateUrl: './andamento-do-laudo.component.html',
  styleUrls: ['./andamento-do-laudo.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AndamentoDoLaudoComponent implements OnInit, OnDestroy {
  readonly consulta = input.required<Consultation>();
  readonly consultaId = input.required<number>();
  readonly patientId = input.required<number>();
  readonly voltaParaAgenda = input<boolean>(false);

  readonly pronto = output<Consultation>();
  readonly escreverAMao = output<void>();

  private readonly consultas = inject(ConsultationService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private intervalo: ReturnType<typeof setInterval> | undefined;
  private tentativas = 0;

  readonly falha = signal<FalhaNoAndamento | null>(null);
  readonly causaDaFalha = signal<string>('');
  readonly transcrita = signal<boolean>(false);

  // A segunda etapa só acende quando o servidor já devolve a transcrição: sem ela, não há como saber que o laudo está sendo gerado.
  readonly etapas = computed<{ rotulo: string; situacao: SituacaoDaEtapa }[]>(() => [
    { rotulo: 'Transcrevendo o áudio', situacao: this.transcrita() ? 'concluida' : 'ativa' },
    { rotulo: 'Gerando o laudo', situacao: this.transcrita() ? 'ativa' : 'pendente' }
  ]);
  readonly secoes = ['Identificação', 'Queixa Principal', 'História da Moléstia Atual (HMA)', 'Conduta Clínica'] as const;

  ngOnInit(): void {
    this.aplicar(this.consulta());
  }

  ngOnDestroy(): void {
    this.parar();
  }

  tentarDeNovo(): void {
    this.falha.set(null);
    this.causaDaFalha.set('');
    this.acompanhar();
  }

  voltar(): void {
    void this.router.navigate(this.voltaParaAgenda() ? ['/agenda'] : ['/patients', this.patientId()]);
  }

  private aplicar(consulta: Consultation): void {
    switch (consulta.status) {
      case 'finalizada':
        this.parar();
        this.pronto.emit(consulta);
        return;
      case 'erro_processamento':
        this.parar();
        this.causaDaFalha.set(textoDaCausaDoErro(consulta.erro_detalhe));
        this.falha.set('REPORT_FAILED');
        return;
      default:
        if (consulta.transcricao) this.transcrita.set(true);
        if (this.intervalo === undefined) this.acompanhar();
    }
  }

  private acompanhar(): void {
    this.parar();
    this.tentativas = 0;
    this.intervalo = setInterval(() => {
      if (this.tentativas >= MAXIMO_DE_CONSULTAS_DO_ANDAMENTO) {
        this.parar();
        this.falha.set('TIMED_OUT');
        return;
      }
      this.tentativas++;
      this.consultas
        .acompanharProcessamento(this.consultaId())
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: consulta => this.aplicar(consulta),
          error: (erro: unknown) => {
            this.parar();
            // No 401 o interceptor já levou para /login com o returnUrl desta tela: não é falha do laudo.
            if (erro instanceof HttpErrorResponse && erro.status === 401) return;
            this.falha.set('CONNECTION');
          }
        });
    }, INTERVALO_DO_ANDAMENTO_MS);
  }

  private parar(): void {
    if (this.intervalo !== undefined) {
      clearInterval(this.intervalo);
      this.intervalo = undefined;
    }
  }
}
