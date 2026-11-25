import { Component, OnInit, computed, signal, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, catchError, of } from 'rxjs';
import { ConsultationService } from '../../services/consultation.service';
import { PrescriptionService } from '../../services/prescription.service';
import { Consultation, TITULO_NEUTRO, VerificacaoLaudo, detalheDaVerificacao, ehImportado } from '../../models/consultation.model';
import { AuthService } from '../../services/auth.service';
import { Prescription } from '../../models/prescription.model';
import { UsuarioSessao } from '../../models/auth.model';
import { SessionExpiredComponent } from '../../components/session-expired/session-expired.component';
import { LaudoExternoComponent } from '../../components/laudo-externo/laudo-externo.component';
import { AndamentoDoLaudoComponent } from '../../components/andamento-do-laudo/andamento-do-laudo.component';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { querEscreverAMao, veioDaAgenda, veioDaBusca } from '../../utils/atendimento';
import { camposRecusados } from '../../utils/erro-422';

export const TITULO_MINIMO = 2;
export const TITULO_MAXIMO = 120;
export const MENSAGEM_DO_TITULO = `O título precisa ter de ${TITULO_MINIMO} a ${TITULO_MAXIMO} caracteres.`;
export const MENSAGEM_DO_LAUDO_VAZIO = 'Escreva ao menos uma seção do laudo.';

@Component({
  selector: 'app-consultation-report',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, SessionExpiredComponent, LaudoExternoComponent, AndamentoDoLaudoComponent],
  templateUrl: './consultation-report.component.html',
  styleUrls: ['./consultation-report.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConsultationReportComponent implements OnInit {
  patientId!: number;
  consultationId!: number;
  today = new Date();

  isEditing = signal<boolean>(false);
  isSaving = signal<boolean>(false);
  showSuccess = signal<boolean>(false);
  sessionExpired = signal<boolean>(false);
  saveNotice = signal<string | null>(null);
  voltaParaAgenda = signal<boolean>(false);
  voltaParaBusca = signal<boolean>(false);

  report = signal({
    identificacao: '',
    queixa_principal: '',
    historia: '',
    conduta: ''
  });

  hasLaudo = signal<boolean>(false);
  carregando = signal<boolean>(true);
  laudoImportado = signal<Consultation | null>(null);
  verificacao = signal<VerificacaoLaudo | null>(null);
  emAndamento = signal<Consultation | null>(null);
  anuncioDoLaudo = signal<string>('');
  titulo = signal<string | null>(null);
  tituloEmEdicao = signal<string>('');
  erroDoTitulo = signal<string | null>(null);
  semAudio = signal<Consultation | null>(null);
  consultaAMao = signal<Consultation | null>(null);
  laudoAMao = signal<boolean>(false);
  erroDoLaudo = signal<string | null>(null);
  readonly tituloMaximo = TITULO_MAXIMO;

  readonly avisoVerificacao = computed(() => {
    const verificacao = this.verificacao();
    if (!verificacao || verificacao.apoiado !== false || this.laudoImportado() || !this.hasLaudo()) return null;
    return { detalhe: detalheDaVerificacao(verificacao) };
  });

  readonly podeEditar = computed(
    () => !this.carregando() && this.laudoImportado() === null && this.emAndamento() === null && this.semAudio() === null
  );
  readonly marca = computed(() => {
    const importado = this.laudoImportado();
    if (importado) return `Laudo Externo — ${importado.clinica_origem}`;
    return this.carregando() ? TITULO_NEUTRO : this.titulo() ?? TITULO_NEUTRO;
  });

  patientPrescriptions = signal<Prescription[]>([]);
  linkedPrescriptionIds = signal<Set<number>>(new Set<number>());
  editSelectedPrescriptionIds = signal<Set<number>>(new Set<number>());

  editBuffer = {
    identificacao: '',
    queixa_principal: '',
    historia: '',
    conduta: ''
  };

  private destroyRef = inject(DestroyRef);
  private auth = inject(AuthService);
  private savingAccountId: number | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private consultationService: ConsultationService,
    private prescriptionService: PrescriptionService
  ) {}

  ngOnInit(): void {
    this.voltaParaAgenda.set(veioDaAgenda(this.route.snapshot.queryParamMap.get('origem')));
    this.voltaParaBusca.set(veioDaBusca(this.route.snapshot.queryParamMap.get('origem')));
    const idParam = this.route.snapshot.paramMap.get('id');
    const consParam = this.route.snapshot.paramMap.get('consultationId');
    if (idParam) this.patientId = +idParam;
    if (consParam) this.consultationId = +consParam;

    if (this.consultationId) {
      this.consultationService.getConsultation(this.consultationId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (consultation) => {
          this.carregando.set(false);
          this.titulo.set(consultation.titulo ?? null);
          this.laudoAMao.set(consultation.laudo_a_mao === true);
          if (ehImportado(consultation)) {
            this.laudoImportado.set(consultation);
            this.hasLaudo.set(!!consultation.laudo);
          } else if (pendenteSemAudio(consultation)) {
            this.semAudio.set(consultation);
            this.hasLaudo.set(false);
            if (querEscreverAMao(this.route.snapshot.queryParamMap.get('escrever'))) this.escreverAMao();
          } else if (emProcessamento(consultation)) {
            this.emAndamento.set(consultation);
            this.hasLaudo.set(false);
          } else if (consultation.laudo) {
            this.parseReportString(consultation.laudo);
            this.verificacao.set(consultation.verificacao_laudo ?? null);
            this.hasLaudo.set(true);
          } else {
            this.hasLaudo.set(false);
          }
        },
        error: (err) => {
          console.error(err);
          this.carregando.set(false);
          this.hasLaudo.set(false);
        }
      });

      this.loadPrescriptions();
    }
  }

  aoFicarPronto(consultation: Consultation): void {
    this.emAndamento.set(null);
    this.titulo.set(consultation.titulo ?? null);
    this.laudoAMao.set(consultation.laudo_a_mao === true);
    if (consultation.laudo) {
      this.parseReportString(consultation.laudo);
      this.verificacao.set(consultation.verificacao_laudo ?? null);
      this.hasLaudo.set(true);
      this.anuncioDoLaudo.set('Laudo pronto.');
    } else {
      this.hasLaudo.set(false);
    }
  }

  // O título começa no neutro: enquanto o médico escreve, a tela não pode anunciar um laudo gerado por IA.
  escreverAMao(): void {
    const consulta = this.emAndamento() ?? this.semAudio();
    if (!consulta) return;
    this.consultaAMao.set(consulta);
    this.emAndamento.set(null);
    this.semAudio.set(null);
    this.titulo.set(TITULO_NEUTRO);
    this.toggleEdit();
  }

  private desistirDoLaudoAMao(): void {
    const consulta = this.consultaAMao();
    if (!consulta) return;
    this.consultaAMao.set(null);
    this.titulo.set(consulta.titulo ?? null);
    if (pendenteSemAudio(consulta)) this.semAudio.set(consulta);
    else this.emAndamento.set(consulta);
  }

  loadPrescriptions() {
    if (!this.patientId || !this.consultationId) return;

    forkJoin({
      patientPrescriptions: this.prescriptionService.getPatientPrescriptions(this.patientId).pipe(
        catchError(() => of([] as Prescription[]))
      ),
      linked: this.prescriptionService.getConsultationPrescriptions(this.consultationId).pipe(
        catchError(() => of([] as Prescription[]))
      )
    })
    .pipe(takeUntilDestroyed(this.destroyRef))
    .subscribe(({ patientPrescriptions, linked }) => {
      this.patientPrescriptions.set(patientPrescriptions || []);
      const ids = (linked || []).map(p => p.id!).filter(id => id != null);
      this.linkedPrescriptionIds.set(new Set<number>(ids));
    });
  }

  linkedPrescriptions(): Prescription[] {
    const ids = this.linkedPrescriptionIds();
    return this.patientPrescriptions().filter(p => p.id != null && ids.has(p.id));
  }

  isPrescriptionSelected(id: number): boolean {
    return this.editSelectedPrescriptionIds().has(id);
  }

  togglePrescription(id: number) {
    const next = new Set(this.editSelectedPrescriptionIds());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.editSelectedPrescriptionIds.set(next);
  }

  parseReportString(reportString: string) {
    const reportObj = {
      identificacao: '',
      queixa_principal: '',
      historia: '',
      conduta: ''
    };

    const sections = reportString.split('### ');
    sections.forEach(section => {
      if (section.trim() === '') return;
      const lines = section.split('\n');
      const title = lines[0].trim().toLowerCase();
      const content = lines.slice(1).join('\n').trim();

      if (title.includes('identifica')) {
        reportObj.identificacao = content;
      } else if (title.includes('queixa')) {
        reportObj.queixa_principal = content;
      } else if (title.includes('história') || title.includes('historia')) {
        reportObj.historia = content;
      } else if (title.includes('conduta')) {
        reportObj.conduta = content;
      }
    });

    this.report.set(reportObj);
  }

  toggleEdit() {
    if (!this.podeEditar()) return;
    if (!this.isEditing()) {
      this.editBuffer = { ...this.report() };
      this.editSelectedPrescriptionIds.set(new Set(this.linkedPrescriptionIds()));
      this.tituloEmEdicao.set(this.titulo() ?? '');
      this.erroDoTitulo.set(null);
      this.erroDoLaudo.set(null);
      this.isEditing.set(true);
    } else {
      this.isEditing.set(false);
      this.sessionExpired.set(false);
      this.saveNotice.set(null);
      this.erroDoLaudo.set(null);
      this.desistirDoLaudoAMao();
    }
  }

  aoMudarOTitulo(valor: string): void {
    this.tituloEmEdicao.set(valor);
    this.erroDoTitulo.set(null);
  }

  saveReport() {
    // O texto é remontado a partir das 4 seções: num documento de outra clínica, isso apagaria o original.
    if (!this.podeEditar()) return;
    if (this.consultaAMao() && semTexto(this.editBuffer)) {
      this.erroDoLaudo.set(MENSAGEM_DO_LAUDO_VAZIO);
      return;
    }
    this.erroDoLaudo.set(null);
    // Só vai no PUT o título que mudou: uma consulta antiga sem título não pode travar o salvar do laudo.
    const titulo = this.tituloEmEdicao().trim();
    const mudouOTitulo = titulo !== (this.titulo() ?? '');
    if (mudouOTitulo && (titulo.length < TITULO_MINIMO || titulo.length > TITULO_MAXIMO)) {
      this.erroDoTitulo.set(MENSAGEM_DO_TITULO);
      return;
    }
    this.erroDoTitulo.set(null);
    this.isSaving.set(true);
    this.sessionExpired.set(false);
    this.saveNotice.set(null);
    this.savingAccountId = this.auth.usuario()?.id ?? null;

    const reportStr = `### Identificação\n${this.editBuffer.identificacao}\n\n### Queixa principal\n${this.editBuffer.queixa_principal}\n\n### História\n${this.editBuffer.historia}\n\n### Conduta\n${this.editBuffer.conduta}\n`;
    const prescription_ids = Array.from(this.editSelectedPrescriptionIds());

    const corpo = mudouOTitulo ? { titulo, laudo: reportStr, prescription_ids } : { laudo: reportStr, prescription_ids };

    this.consultationService.updateConsultation(this.consultationId, corpo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (salva) => {
        this.report.set({ ...this.editBuffer });
        this.titulo.set(salva?.titulo ?? this.titulo());
        this.verificacao.set(salva?.verificacao_laudo ?? null);
        this.laudoAMao.set(salva?.laudo_a_mao === true);
        this.consultaAMao.set(null);
        this.linkedPrescriptionIds.set(new Set(this.editSelectedPrescriptionIds()));
        this.hasLaudo.set(true);
        this.isSaving.set(false);
        this.isEditing.set(false);

        this.showSuccess.set(true);
        setTimeout(() => this.showSuccess.set(false), 3000);
      },
      error: (err: unknown) => {
        console.error(err);
        this.isSaving.set(false);
        if (err instanceof HttpErrorResponse && err.status === 401) {
          this.sessionExpired.set(true);
          return;
        }
        if (err instanceof HttpErrorResponse && err.status === 422 && camposRecusados(err).includes('titulo')) {
          this.erroDoTitulo.set(MENSAGEM_DO_TITULO);
          return;
        }
        if (err instanceof HttpErrorResponse && err.status === 400 && this.consultaAMao()) {
          this.erroDoLaudo.set(MENSAGEM_DO_LAUDO_VAZIO);
          return;
        }
        this.saveNotice.set('Não foi possível salvar o laudo. Tente novamente.');
      }
    });
  }

  // Só a mesma conta salva sozinha: com outra, o laudo seria gravado por quem não o editou.
  resumeAfterLogin(usuario: UsuarioSessao): void {
    this.sessionExpired.set(false);
    if (usuario.id === this.savingAccountId) {
      this.saveReport();
      return;
    }
    this.saveNotice.set('Você entrou com outra conta. O texto continua na tela: confira e clique em "Salvar Alterações".');
  }

  goBack() {
    if (this.voltaParaAgenda()) this.router.navigate(['/agenda']);
    else if (this.voltaParaBusca()) this.router.navigate(['/buscar-laudos']);
    else this.router.navigate(['/patients', this.patientId]);
  }

  printReport() {
    window.print();
  }
}

function pendenteSemAudio(consultation: Consultation): boolean {
  return consultation.status === 'pendente' && !consultation.audio_path;
}

function semTexto(laudo: Record<string, string>): boolean {
  return Object.values(laudo).every(secao => secao.trim() === '');
}

function emProcessamento(consultation: Consultation): boolean {
  return consultation.status === 'pendente' || consultation.status === 'processando' || consultation.status === 'erro_processamento';
}
