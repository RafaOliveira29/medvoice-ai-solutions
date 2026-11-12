import { Component, OnInit, signal, computed, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { DatePipe, NgClass, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin, catchError, of } from 'rxjs';
import { PrescriptionService } from '../../services/prescription.service';
import { ConsultationService } from '../../services/consultation.service';
import { PatientService } from '../../services/patient.service';
import { ExamRequestService } from '../../services/exam-request.service';
import { AuthService } from '../../services/auth.service';
import { Consultation, ROTULO_STATUS_CONSULTA, ehImportado } from '../../models/consultation.model';
import { ITENS_MAXIMOS_DA_RECEITA, Prescription } from '../../models/prescription.model';
import { EXAMES_MAXIMOS_DO_PEDIDO, ExamRequest, INDICACAO_MAXIMA } from '../../models/exam.model';
import { Patient } from '../../models/patient.model';
import { UsuarioSessao } from '../../models/auth.model';
import { SessionExpiredComponent } from '../../components/session-expired/session-expired.component';
import { detalheDoErro } from '../../utils/arquivo-pdf';
import {
  LinhaDeExame,
  LinhaDeMedicamento,
  MENSAGEM_NADA_PREENCHIDO,
  MENSAGEM_PEDIDO_VAZIO,
  MENSAGEM_RECEITA_VAZIA,
  ModoDoReceituario,
  TITULO_MAXIMO,
  consultaDoPedido,
  examesPreenchidos,
  itensPreenchidos,
  primeiraLinhaIncompleta,
  textoOuNulo,
  tituloDaReceita
} from './receituario';

type Etapa = 'receita' | 'pedido';

@Component({
  selector: 'app-prescription-form',
  standalone: true,
  imports: [DatePipe, NgClass, NgTemplateOutlet, SessionExpiredComponent],
  templateUrl: './prescription-form.component.html',
  styleUrls: ['./prescription-form.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PrescriptionFormComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly prescriptionService = inject(PrescriptionService);
  private readonly consultationService = inject(ConsultationService);
  private readonly patientService = inject(PatientService);
  private readonly pedidosService = inject(ExamRequestService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly statusLabels = ROTULO_STATUS_CONSULTA;
  readonly ehImportado = ehImportado;
  readonly itensMaximos = ITENS_MAXIMOS_DA_RECEITA;
  readonly examesMaximos = EXAMES_MAXIMOS_DO_PEDIDO;
  readonly indicacaoMaxima = INDICACAO_MAXIMA;
  readonly tituloMaximo = TITULO_MAXIMO;
  readonly hoje = new Date();

  patientId = 0;
  prescriptionId: number | null = null;
  requestId: number | null = null;

  readonly modo = signal<ModoDoReceituario>('novo');
  readonly isLoading = signal(true);
  readonly hasError = signal(false);
  readonly isSaving = signal(false);
  readonly sessionExpired = signal(false);
  readonly saveNotice = signal<string | null>(null);
  readonly aviso = signal('');
  readonly etapaQueFalhou = signal<Etapa | null>(null);
  readonly salvo = signal(false);

  readonly paciente = signal<Patient | null>(null);
  readonly consultations = signal<Consultation[]>([]);
  readonly selectedConsultationIds = signal<ReadonlySet<number>>(new Set<number>());
  readonly receitaSalva = signal<Prescription | null>(null);
  readonly pedidoSalvo = signal<ExamRequest | null>(null);

  readonly titulo = signal('');
  readonly observacoes = signal('');
  readonly medicamentos = signal<LinhaDeMedicamento[]>([]);
  readonly indicacao = signal('');
  readonly exames = signal<LinhaDeExame[]>([]);

  readonly confirmandoExclusao = signal(false);
  readonly excluindo = signal(false);
  readonly erroDaExclusao = signal('');

  private proximaChave = 1;
  private savingAccountId: number | null = null;

  readonly editando = signal(false);
  readonly atualizado = signal<string | null>(null);
  private esconderAtualizado: ReturnType<typeof setTimeout> | null = null;

  readonly mostraMedicamentos = computed(() => this.modo() !== 'pedido');
  readonly mostraExames = computed(() => this.modo() !== 'receita');

  private readonly autor = computed(() => {
    switch (this.modo()) {
      case 'receita': return this.receitaSalva()?.medico_id;
      case 'pedido': return this.pedidoSalvo()?.medico_id;
      default: return undefined;
    }
  });

  readonly ehDono = computed(() => this.autor() !== undefined && this.autor() === this.auth.usuario()?.id);
  readonly outroMedico = computed(() => this.autor() !== undefined && !this.ehDono());
  readonly emEdicao = computed(() => (this.modo() === 'novo' ? !this.salvo() : this.editando()));
  readonly somenteLeitura = computed(() => !this.emEdicao());

  readonly podeEditar = computed(() => this.modo() !== 'novo' && !this.isLoading() && !this.hasError() && this.ehDono() && !this.editando());

  readonly tituloDaTela = computed(() => {
    switch (this.modo()) {
      case 'receita': return this.editando() ? 'Editar receita' : 'Receita';
      case 'pedido': return this.editando() ? 'Editar pedido de exame' : 'Pedido de exame';
      default: return 'Novo receituário';
    }
  });

  readonly podeImprimir = computed(() => !this.isLoading() && !this.hasError() && !this.emEdicao());
  readonly podeExcluirPedido = computed(() => this.modo() === 'pedido' && this.ehDono() && !this.editando() && this.pedidoSalvo() !== null);

  readonly leReceita = computed(() => this.mostraMedicamentos() && (this.modo() !== 'novo' || this.receitaSalva() !== null));
  readonly lePedido = computed(() => this.mostraExames() && (this.modo() !== 'novo' || this.pedidoSalvo() !== null));
  readonly laudosVinculados = computed(() => this.consultations().filter(c => c.id != null && this.selectedConsultationIds().has(c.id)));

  readonly itensParaImprimir = computed(() => itensPreenchidos(this.medicamentos()));
  readonly examesParaImprimir = computed(() => examesPreenchidos(this.exames()));
  readonly imprimeReceita = computed(() => this.mostraMedicamentos() && (this.itensParaImprimir().length > 0 || this.observacoes().trim() !== ''));
  readonly imprimePedido = computed(() => this.mostraExames() && this.examesParaImprimir().length > 0);

  readonly medicoDaFolha = computed(() => {
    const documento = this.modo() === 'pedido' ? this.pedidoSalvo() : this.receitaSalva() ?? this.pedidoSalvo();
    return documento ? { nome: documento.medico_nome, crm: documento.medico_crm } : null;
  });

  readonly dataDaFolha = computed(() => {
    const documento = this.modo() === 'pedido' ? this.pedidoSalvo() : this.receitaSalva() ?? this.pedidoSalvo();
    return documento?.data ?? this.hoje.toISOString();
  });

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.limparAtualizado());
    const parametros = this.route.snapshot.paramMap;
    this.patientId = Number(parametros.get('id'));
    const receita = parametros.get('prescriptionId');
    const pedido = parametros.get('requestId');
    if (receita) {
      this.prescriptionId = Number(receita);
      this.modo.set('receita');
    } else if (pedido) {
      this.requestId = Number(pedido);
      this.modo.set('pedido');
    }
    this.loadData();
  }

  loadData(): void {
    this.isLoading.set(true);
    this.hasError.set(false);
    forkJoin({
      consultations: this.consultationService.getPatientConsultations(this.patientId).pipe(catchError(() => of([] as Consultation[]))),
      paciente: this.patientService.getPatient(this.patientId).pipe(catchError(() => of(null))),
      receita: this.prescriptionId ? this.prescriptionService.getPrescription(this.prescriptionId) : of(null),
      pedido: this.requestId ? this.pedidosService.ver(this.requestId) : of(null)
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ consultations, paciente, receita, pedido }) => {
          this.consultations.set(consultations.filter(c => c.status !== 'erro_processamento'));
          this.paciente.set(paciente);
          this.preencher(receita, pedido);
          this.isLoading.set(false);
        },
        error: () => {
          this.hasError.set(true);
          this.isLoading.set(false);
        }
      });
  }

  private preencher(receita: Prescription | null, pedido: ExamRequest | null): void {
    this.receitaSalva.set(receita);
    this.pedidoSalvo.set(pedido);
    if (receita) {
      this.titulo.set(receita.titulo);
      this.observacoes.set(receita.conteudo ?? '');
      this.selectedConsultationIds.set(new Set((receita.consultas ?? []).map(c => c.id).filter((id): id is number => id != null)));
    }
    if (pedido) {
      this.indicacao.set(pedido.indicacao_clinica ?? '');
      this.selectedConsultationIds.set(new Set(pedido.consultation_id === null ? [] : [pedido.consultation_id]));
    }
    const itens = receita?.itens ?? [];
    this.medicamentos.set(itens.length > 0 ? itens.map(item => this.novaLinhaDeMedicamento(item.medicamento, item.posologia)) : [this.novaLinhaDeMedicamento()]);
    const exames = pedido?.exames ?? [];
    this.exames.set(exames.length > 0 ? exames.map(exame => this.novaLinhaDeExame(exame.descricao, exame.id)) : [this.novaLinhaDeExame()]);
  }

  private novaLinhaDeMedicamento(medicamento = '', posologia = ''): LinhaDeMedicamento {
    return { chave: this.proximaChave++, medicamento, posologia };
  }

  private novaLinhaDeExame(descricao = '', id: number | null = null): LinhaDeExame {
    return { chave: this.proximaChave++, id, descricao };
  }

  valorDe(evento: Event): string {
    return (evento.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  mudarMedicamento(chave: number, campo: 'medicamento' | 'posologia', evento: Event): void {
    const valor = this.valorDe(evento);
    this.medicamentos.update(linhas => linhas.map(linha => (linha.chave === chave ? { ...linha, [campo]: valor } : linha)));
  }

  adicionarMedicamento(): void {
    if (this.medicamentos().length >= ITENS_MAXIMOS_DA_RECEITA) return;
    this.medicamentos.update(linhas => [...linhas, this.novaLinhaDeMedicamento()]);
  }

  removerMedicamento(chave: number): void {
    this.medicamentos.update(linhas => (linhas.length === 1 ? [this.novaLinhaDeMedicamento()] : linhas.filter(linha => linha.chave !== chave)));
  }

  mudarExame(chave: number, evento: Event): void {
    const valor = this.valorDe(evento);
    this.exames.update(linhas => linhas.map(linha => (linha.chave === chave ? { ...linha, descricao: valor } : linha)));
  }

  adicionarExame(): void {
    if (this.exames().length >= EXAMES_MAXIMOS_DO_PEDIDO) return;
    this.exames.update(linhas => [...linhas, this.novaLinhaDeExame()]);
  }

  removerExame(chave: number): void {
    this.exames.update(linhas => (linhas.length === 1 ? [this.novaLinhaDeExame()] : linhas.filter(linha => linha.chave !== chave)));
  }

  laudoTitulo(cons: Consultation): string {
    if (ehImportado(cons) && cons.titulo) return cons.titulo;
    const queixa = extrairQueixa(cons.laudo ?? undefined);
    const palavras = queixa.split(/\s+/).filter(palavra => palavra.length > 0);
    if (palavras.length > 0) {
      const titulo = palavras.slice(0, 3).join(' ');
      return palavras.length > 3 ? `${titulo}…` : titulo;
    }
    return `Consulta #${cons.id}`;
  }

  isConsultationSelected(id: number): boolean {
    return this.selectedConsultationIds().has(id);
  }

  toggleConsultation(id: number): void {
    const proximo = new Set(this.selectedConsultationIds());
    if (proximo.has(id)) proximo.delete(id);
    else proximo.add(id);
    this.selectedConsultationIds.set(proximo);
  }

  salvar(): void {
    if (this.isSaving() || this.somenteLeitura()) return;
    const problema = this.problemaDoFormulario();
    if (problema) {
      this.aviso.set(problema);
      return;
    }
    this.aviso.set('');
    this.etapaQueFalhou.set(null);
    this.sessionExpired.set(false);
    this.saveNotice.set(null);
    this.savingAccountId = this.auth.usuario()?.id ?? null;
    this.isSaving.set(true);
    if (this.modo() === 'pedido') {
      this.salvarPedido();
      return;
    }
    if (!this.temReceita()) {
      this.salvarPedido();
      return;
    }
    this.salvarReceita();
  }

  tentarPedidoDeNovo(): void {
    this.aviso.set('');
    this.etapaQueFalhou.set(null);
    this.savingAccountId = this.auth.usuario()?.id ?? null;
    this.isSaving.set(true);
    this.salvarPedido();
  }

  private salvarReceita(): void {
    const itens = itensPreenchidos(this.medicamentos());
    const dados = {
      titulo: tituloDaReceita(this.titulo(), itens, this.hoje),
      conteudo: textoOuNulo(this.observacoes()),
      itens,
      consultation_ids: Array.from(this.selectedConsultationIds())
    };
    const pedido$: Observable<Prescription> = this.prescriptionId
      ? this.prescriptionService.updatePrescription(this.prescriptionId, dados)
      : this.prescriptionService.createPrescription({ ...dados, paciente_id: this.patientId });
    pedido$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: receita => {
        this.receitaSalva.set(receita);
        this.prescriptionId = receita.id ?? this.prescriptionId;
        if (this.modo() === 'receita') {
          this.concluirEdicao('Receita atualizada.');
          return;
        }
        if (this.temPedido()) {
          this.salvarPedido();
          return;
        }
        this.concluir();
      },
      error: (err: unknown) => this.falhou(err, 'receita')
    });
  }

  private salvarPedido(): void {
    const exames = examesPreenchidos(this.exames());
    const consulta = consultaDoPedido(Array.from(this.selectedConsultationIds()));
    const indicacao = textoOuNulo(this.indicacao());
    const pedido$: Observable<ExamRequest> = this.requestId
      ? this.pedidosService.editar(this.requestId, { consultation_id: consulta, indicacao_clinica: indicacao, exames })
      : this.pedidosService.criar({ paciente_id: this.patientId, consultation_id: consulta, indicacao_clinica: indicacao, exames: exames.map(({ descricao }) => ({ descricao })) });
    pedido$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: pedido => {
        this.pedidoSalvo.set(pedido);
        if (this.modo() === 'pedido') {
          this.concluirEdicao('Pedido de exame atualizado.');
          return;
        }
        this.requestId = pedido.id;
        this.concluir();
      },
      error: (err: unknown) => this.falhou(err, 'pedido')
    });
  }

  private concluir(): void {
    this.isSaving.set(false);
    this.salvo.set(true);
  }

  editar(): void {
    if (!this.podeEditar()) return;
    this.limparAtualizado();
    this.aviso.set('');
    this.etapaQueFalhou.set(null);
    this.saveNotice.set(null);
    this.editando.set(true);
  }

  cancelarEdicao(): void {
    if (this.isSaving()) return;
    this.preencher(this.receitaSalva(), this.pedidoSalvo());
    this.aviso.set('');
    this.saveNotice.set(null);
    this.editando.set(false);
  }

  private concluirEdicao(mensagem: string): void {
    this.isSaving.set(false);
    this.preencher(this.receitaSalva(), this.pedidoSalvo());
    this.editando.set(false);
    this.limparAtualizado();
    this.atualizado.set(mensagem);
    this.esconderAtualizado = setTimeout(() => this.atualizado.set(null), 4000);
  }

  private limparAtualizado(): void {
    if (this.esconderAtualizado !== null) clearTimeout(this.esconderAtualizado);
    this.esconderAtualizado = null;
    this.atualizado.set(null);
  }

  private falhou(err: unknown, etapa: Etapa): void {
    this.isSaving.set(false);
    if (err instanceof HttpErrorResponse && err.status === 401) {
      this.sessionExpired.set(true);
      return;
    }
    const detalhe = err instanceof HttpErrorResponse ? detalheDoErro(err) : null;
    const motivo = detalhe ?? 'Confira os dados e tente novamente.';
    if (etapa === 'pedido' && this.modo() === 'novo' && this.receitaSalva()) {
      this.etapaQueFalhou.set('pedido');
      this.aviso.set(`A receita foi salva, mas o pedido de exame não. ${motivo}`);
      return;
    }
    const documento = etapa === 'receita' ? 'a receita' : 'o pedido de exame';
    this.aviso.set(`Não foi possível salvar ${documento}. ${motivo}`);
  }

  // Só a mesma conta salva sozinha: a receita e o pedido são registrados em nome do médico da sessão.
  resumeAfterLogin(usuario: UsuarioSessao): void {
    this.sessionExpired.set(false);
    if (usuario.id === this.savingAccountId) {
      this.salvar();
      return;
    }
    this.saveNotice.set('Você entrou com outra conta. O receituário continua na tela: confira e clique em "Salvar".');
  }

  pedirExclusaoDoPedido(): void {
    this.limparAtualizado();
    this.erroDaExclusao.set('');
    this.confirmandoExclusao.set(true);
  }

  cancelarExclusao(): void {
    if (!this.excluindo()) this.confirmandoExclusao.set(false);
  }

  excluirPedido(): void {
    if (this.requestId === null) return;
    this.excluindo.set(true);
    this.erroDaExclusao.set('');
    this.pedidosService
      .excluir(this.requestId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.excluindo.set(false);
          this.voltar('exames');
        },
        error: (err: unknown) => {
          this.excluindo.set(false);
          const detalhe = err instanceof HttpErrorResponse ? detalheDoErro(err) : null;
          this.erroDaExclusao.set(detalhe ?? 'Não foi possível excluir o pedido agora. Tente novamente.');
        }
      });
  }

  goBack(): void {
    this.voltar(this.modo() === 'pedido' ? 'exames' : 'receituario');
  }

  private voltar(aba: 'receituario' | 'exames'): void {
    void this.router.navigate(['/patients', this.patientId], { queryParams: { aba } });
  }

  printPrescription(): void {
    window.print();
  }

  private temReceita(): boolean {
    return itensPreenchidos(this.medicamentos()).length > 0 || this.observacoes().trim() !== '';
  }

  private temPedido(): boolean {
    return examesPreenchidos(this.exames()).length > 0;
  }

  private problemaDoFormulario(): string | null {
    if (this.mostraMedicamentos()) {
      const linha = primeiraLinhaIncompleta(this.medicamentos());
      if (linha !== null) return `Complete o medicamento e a posologia da linha ${linha}, ou apague a linha.`;
    }
    switch (this.modo()) {
      case 'receita': return this.temReceita() ? null : MENSAGEM_RECEITA_VAZIA;
      case 'pedido': return this.temPedido() ? null : MENSAGEM_PEDIDO_VAZIO;
      default: return this.temReceita() || this.temPedido() ? null : MENSAGEM_NADA_PREENCHIDO;
    }
  }
}

function extrairQueixa(laudo?: string): string {
  if (!laudo) return '';
  for (const secao of laudo.split('### ')) {
    if (secao.trim() === '') continue;
    const linhas = secao.split('\n');
    if (linhas[0].trim().toLowerCase().includes('queixa')) return linhas.slice(1).join('\n').trim();
  }
  return '';
}
