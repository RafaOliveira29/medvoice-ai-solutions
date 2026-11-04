import { Component, OnInit, OnDestroy, signal, ViewChild, ElementRef, computed, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ConsultationService } from '../../services/consultation.service';
import { AudioRecordingService, RecordingState } from '../../services/audio-recording.service';
import { LoginFormComponent } from '../../components/login-form/login-form.component';
import { NovaConsulta } from '../../models/consultation.model';
import { ORIGEM_AGENDA, idDoAgendamento } from '../../utils/atendimento';
import { Observable, of } from 'rxjs';
import { map, switchMap, tap } from 'rxjs/operators';

// O 409 de "já vinculado" só se distingue dos outros pelo texto; se o back mudar a frase, a tela perde só o aviso extra.
const MENSAGEM_JA_VINCULADO = 'Esse agendamento já tem uma consulta registrada.';

function detalheDe(err: HttpErrorResponse): string | null {
  const detalhe: unknown = err.error?.detail;
  return typeof detalhe === 'string' ? detalhe : null;
}

@Component({
  selector: 'app-consultation-recording',
  standalone: true,
  imports: [CommonModule, LoginFormComponent],
  templateUrl: './consultation-recording.component.html',
  styleUrls: ['./consultation-recording.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConsultationRecordingComponent implements OnInit, OnDestroy {
  @ViewChild('audioCanvas', { static: false }) canvasRef!: ElementRef<HTMLCanvasElement>;

  patientId!: number;

  state = signal<RecordingState>('IDLE');
  errorMessage = signal<string>('');

  timeElapsed = signal<number>(0);
  formattedTime = computed(() => this.formatTime(this.timeElapsed()));

  private audioBlob = signal<Blob | null>(null);
  hasPendingAudio = computed(() => this.audioBlob() !== null);

  private appointmentId = signal<number | null>(null);
  atendeAgendamento = computed(() => this.appointmentId() !== null);
  recusaDoAgendamento = signal<string | null>(null);
  agendamentoJaVinculado = computed(() => this.recusaDoAgendamento() === MENSAGEM_JA_VINCULADO);
  recusaDoTamanho = signal<string | null>(null);

  private consultationId: number | null = null;
  private analyser: AnalyserNode | null = null;
  private timerInterval: ReturnType<typeof setInterval> | null = null;
  private animationFrameId: number | null = null;
  private destroyRef = inject(DestroyRef);

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private consultationService: ConsultationService,
    private audioRecordingService: AudioRecordingService
  ) {}

  ngOnInit(): void {
    this.appointmentId.set(idDoAgendamento(this.route.snapshot.queryParamMap.get('appointment_id')));
    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam) {
      this.patientId = +idParam;
      this.startRecording();
    } else {
      this.state.set('ERROR');
      this.errorMessage.set('Paciente não identificado.');
    }
  }

  ngOnDestroy(): void {
    this.cleanup();
  }

  async startRecording(): Promise<void> {
    try {
      await this.audioRecordingService.startRecording(() => {
      });

      const audioSetup = this.audioRecordingService.setupAudioContextForVisualizer();
      if (audioSetup) {
        this.analyser = audioSetup.analyser;
      }

      this.state.set('RECORDING');
      this.startTimer();

      setTimeout(() => {
        this.drawAudioWave();
      }, 100);

    } catch (err: unknown) {
      this.state.set('ERROR');
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError') {
          this.errorMessage.set('Acesso ao microfone negado. Permita o acesso no seu navegador.');
        } else if (err.name === 'NotFoundError') {
          this.errorMessage.set('Nenhum microfone encontrado.');
        } else {
          this.errorMessage.set('Erro desconhecido ao iniciar gravação de áudio.');
        }
      } else {
        this.errorMessage.set('Erro crítico no sistema de áudio.');
      }
      console.error(err);
    }
  }

  togglePause(): void {
    if (this.state() === 'RECORDING') {
      this.audioRecordingService.pauseRecording();
      this.audioRecordingService.suspendAudioContext();
      this.state.set('PAUSED');
      this.pauseTimer();
    } else if (this.state() === 'PAUSED') {
      this.audioRecordingService.resumeRecording();
      this.audioRecordingService.resumeAudioContext();
      this.state.set('RECORDING');
      this.startTimer();
    }
  }

  async finishRecording(): Promise<void> {
    this.state.set('FINISHED');
    this.pauseTimer();
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }

    try {
      this.audioBlob.set(await this.audioRecordingService.stopRecording());
      this.audioRecordingService.cleanup();
      this.sendAudio();
    } catch (err: unknown) {
       console.error(err);
       this.errorMessage.set('Erro ao processar o arquivo de áudio final.');
       this.state.set('ERROR');
    }
  }

  sendAudio(): void {
    const audioBlob = this.audioBlob();
    if (!audioBlob) return;

    this.state.set('FINISHED');
    this.resolveConsultationId()
      .pipe(
        switchMap(consultationId => this.consultationService.uploadConsultationAudio(consultationId, audioBlob)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: (updatedConsultation) => {
          const processamento = ['/patients', this.patientId, 'consultations', updatedConsultation.id, 'process'];
          if (this.atendeAgendamento()) {
            this.router.navigate(processamento, { queryParams: ORIGEM_AGENDA });
          } else {
            this.router.navigate(processamento);
          }
        },
        error: (err: unknown) => {
          console.error(err);
          if (err instanceof HttpErrorResponse && err.status === 401) {
            this.state.set('SESSION_EXPIRED');
            return;
          }
          if (err instanceof HttpErrorResponse && this.foiRecusaDoAgendamento(err)) {
            this.recusaDoAgendamento.set(detalheDe(err) ?? 'Não foi possível ligar a gravação a este agendamento.');
            this.state.set('ERROR');
            return;
          }
          // Recusa definitiva: o mesmo áudio devolveria o mesmo 413, então não há "Enviar novamente".
          if (err instanceof HttpErrorResponse && err.status === 413) {
            this.recusaDoTamanho.set(detalheDe(err) ?? 'O áudio passa do limite de tamanho e não foi gravado.');
            this.state.set('ERROR');
            return;
          }
          this.errorMessage.set('Erro no upload do áudio ou criação da consulta.');
          this.state.set('ERROR');
        }
      });
  }

  // Recusa definitiva: "Enviar novamente" repetiria o mesmo erro, e o áudio só tem saída como consulta sem vínculo.
  private foiRecusaDoAgendamento(err: HttpErrorResponse): boolean {
    return (err.status === 404 || err.status === 409) && this.atendeAgendamento() && this.consultationId === null;
  }

  salvarSemVinculo(): void {
    this.appointmentId.set(null);
    this.recusaDoAgendamento.set(null);
    this.sendAudio();
  }

  private resolveConsultationId(): Observable<number> {
    if (this.consultationId !== null) {
      return of(this.consultationId);
    }
    return this.consultationService.createConsultation(this.novaConsulta()).pipe(
      map(consultation => consultation.id!),
      tap(consultationId => (this.consultationId = consultationId))
    );
  }

  private novaConsulta(): NovaConsulta {
    const appointmentId = this.appointmentId();
    return appointmentId === null
      ? { paciente_id: this.patientId }
      : { paciente_id: this.patientId, appointment_id: appointmentId };
  }

  cancelRecording(): void {
    this.cleanup();
    this.router.navigate(this.atendeAgendamento() ? ['/agenda'] : ['/patients', this.patientId]);
  }

  private drawAudioWave = (): void => {
    if (!this.canvasRef || !this.analyser) return;

    const canvas = this.canvasRef.nativeElement;
    const canvasCtx = canvas.getContext('2d');
    if (!canvasCtx) return;

    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const draw = () => {
      if (this.state() === 'FINISHED') return;
      this.animationFrameId = requestAnimationFrame(draw);

      if (this.state() === 'PAUSED') return;

      this.analyser!.getByteFrequencyData(dataArray);

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      canvasCtx.scale(dpr, dpr);

      const WIDTH = rect.width;
      const HEIGHT = rect.height;

      canvasCtx.clearRect(0, 0, WIDTH, HEIGHT);

      const barWidth = (WIDTH / bufferLength) * 2.5;
      let barHeight;
      let x = 0;

      const gradient = canvasCtx.createLinearGradient(0, HEIGHT, 0, 0);
      gradient.addColorStop(0, '#0284c7');
      gradient.addColorStop(1, '#38bdf8');

      for (let i = 0; i < bufferLength; i++) {
        barHeight = (dataArray[i] / 255) * HEIGHT;
        canvasCtx.fillStyle = gradient;

        const r = barWidth / 2;
        canvasCtx.beginPath();
        if (canvasCtx.roundRect) {
            canvasCtx.roundRect(x, HEIGHT - barHeight, barWidth - 1, barHeight, [r, r, 0, 0]);
        } else {
            canvasCtx.rect(x, HEIGHT - barHeight, barWidth - 1, barHeight);
        }
        canvasCtx.fill();

        x += barWidth;
      }
    };

    draw();
  };

  private startTimer(): void {
    this.timerInterval = setInterval(() => {
      this.timeElapsed.update(v => v + 1);
    }, 1000);
  }

  private pauseTimer(): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
    }
  }

  private formatTime(seconds: number): string {
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }

  private cleanup(): void {
    this.pauseTimer();
    if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);
    this.audioRecordingService.cleanup();
  }
}
