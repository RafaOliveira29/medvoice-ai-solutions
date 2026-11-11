import { ChangeDetectionStrategy, Component, DestroyRef, LOCALE_ID, computed, inject, input, OnInit, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { ExamRequest, ExamRequestItem, ExamResult } from '../../models/exam.model';
import { ExamRequestService } from '../../services/exam-request.service';
import { ExamResultService } from '../../services/exam-result.service';
import { AbrirPdfService } from '../../services/abrir-pdf.service';
import { AuthService } from '../../services/auth.service';
import { mensagemDoEnvio, tamanhoLegivel, validarArquivoPdf } from '../../utils/arquivo-pdf';

interface OpcaoDeExame {
  id: number;
  rotulo: string;
}

@Component({
  selector: 'app-exames-do-paciente',
  standalone: true,
  imports: [DatePipe, NgTemplateOutlet, RouterLink],
  templateUrl: './exames-do-paciente.component.html',
  styleUrls: ['./exames-do-paciente.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ExamesDoPacienteComponent implements OnInit {
  readonly pacienteId = input.required<number>();

  private readonly pedidosService = inject(ExamRequestService);
  private readonly resultadosService = inject(ExamResultService);
  private readonly abrirPdf = inject(AbrirPdfService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly datas = new DatePipe(inject(LOCALE_ID));

  readonly pedidos = signal<ExamRequest[]>([]);
  readonly resultados = signal<ExamResult[]>([]);
  readonly carregando = signal(true);
  readonly erroAoCarregar = signal(false);
  readonly aviso = signal('');
  readonly confirmacao = signal('');
  readonly abrindo = signal<number | null>(null);

  readonly envioAberto = signal(false);
  readonly exameDoEnvio = signal<number | null>(null);
  readonly arquivo = signal<File | null>(null);
  readonly titulo = signal('');
  readonly enviando = signal(false);
  readonly erroDoEnvio = signal('');

  readonly aExcluir = signal<ExamResult | null>(null);
  readonly excluindo = signal(false);
  readonly erroDaExclusao = signal('');

  readonly resultadosPorExame = computed(() => {
    const mapa = new Map<number, ExamResult[]>();
    for (const resultado of this.resultados()) {
      if (resultado.exam_request_item_id === null) continue;
      const lista = mapa.get(resultado.exam_request_item_id) ?? [];
      lista.push(resultado);
      mapa.set(resultado.exam_request_item_id, lista);
    }
    return mapa;
  });

  readonly avulsos = computed(() => {
    const idsDosExames = new Set(this.pedidos().flatMap(pedido => pedido.exames.map(exame => exame.id)));
    return this.resultados().filter(r => r.exam_request_item_id === null || !idsDosExames.has(r.exam_request_item_id));
  });

  readonly opcoesDeExame = computed<OpcaoDeExame[]>(() =>
    this.pedidos().flatMap(pedido =>
      pedido.exames.map(exame => ({ id: exame.id, rotulo: `${exame.descricao} (pedido de ${this.datas.transform(pedido.data, 'dd/MM/yyyy')})` }))
    )
  );

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    this.carregando.set(true);
    this.erroAoCarregar.set(false);
    forkJoin({
      pedidos: this.pedidosService.doPaciente(this.pacienteId()),
      resultados: this.resultadosService.doPaciente(this.pacienteId())
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ pedidos, resultados }) => {
          this.pedidos.set(pedidos);
          this.resultados.set(resultados);
          this.carregando.set(false);
        },
        error: () => {
          this.erroAoCarregar.set(true);
          this.carregando.set(false);
        }
      });
  }

  ehDono(pedido: ExamRequest): boolean {
    return pedido.medico_id === this.auth.usuario()?.id;
  }

  resultadosDo(exame: ExamRequestItem): ExamResult[] {
    return this.resultadosPorExame().get(exame.id) ?? [];
  }

  nomeDoResultado(resultado: ExamResult, avulso: boolean): string {
    if (resultado.titulo) return resultado.titulo;
    if (avulso && resultado.exame_descricao) return resultado.exame_descricao;
    return resultado.nome_original;
  }

  origemDoResultado(resultado: ExamResult): string {
    return resultado.enviado_pelo_paciente ? 'Enviado pelo paciente' : `Anexado por ${resultado.enviado_por_nome}`;
  }

  tamanho(resultado: ExamResult): string {
    return tamanhoLegivel(resultado.tamanho_bytes);
  }

  abrir(resultado: ExamResult): void {
    this.aviso.set('');
    this.abrindo.set(resultado.id);
    this.abrirPdf
      .abrir(this.resultadosService.arquivo(resultado.id), `resultado-exame-${resultado.id}.pdf`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.abrindo.set(null),
        error: (err: unknown) => {
          this.abrindo.set(null);
          this.aviso.set(mensagemDeAbrir(err));
        }
      });
  }

  abrirEnvio(exameId: number | null): void {
    this.exameDoEnvio.set(exameId);
    this.arquivo.set(null);
    this.titulo.set('');
    this.erroDoEnvio.set('');
    this.confirmacao.set('');
    this.envioAberto.set(true);
  }

  fecharEnvio(): void {
    if (this.enviando()) return;
    this.envioAberto.set(false);
  }

  escolherExame(evento: Event): void {
    const valor = (evento.target as HTMLSelectElement).value;
    this.exameDoEnvio.set(valor === '' ? null : Number(valor));
  }

  escolherArquivo(evento: Event): void {
    const escolhido = (evento.target as HTMLInputElement).files?.item(0) ?? null;
    this.arquivo.set(escolhido);
    this.erroDoEnvio.set(escolhido ? validarArquivoPdf(escolhido) ?? '' : '');
  }

  mudarTitulo(evento: Event): void {
    this.titulo.set((evento.target as HTMLInputElement).value);
  }

  enviar(): void {
    const arquivo = this.arquivo();
    if (!arquivo) {
      this.erroDoEnvio.set('Escolha o PDF do resultado.');
      return;
    }
    const problema = validarArquivoPdf(arquivo);
    if (problema) {
      this.erroDoEnvio.set(problema);
      return;
    }
    this.enviando.set(true);
    this.erroDoEnvio.set('');
    this.resultadosService
      .anexar(this.pacienteId(), { arquivo, titulo: this.titulo(), examRequestItemId: this.exameDoEnvio() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: resultado => {
          this.enviando.set(false);
          this.resultados.update(lista => [resultado, ...lista]);
          this.envioAberto.set(false);
          this.confirmacao.set('Resultado anexado.');
        },
        error: (err: unknown) => {
          this.enviando.set(false);
          this.erroDoEnvio.set(mensagemDoEnvio(err));
        }
      });
  }

  pedirExclusao(resultado: ExamResult): void {
    this.erroDaExclusao.set('');
    this.confirmacao.set('');
    this.aExcluir.set(resultado);
  }

  cancelarExclusao(): void {
    if (this.excluindo()) return;
    this.aExcluir.set(null);
  }

  excluir(): void {
    const resultado = this.aExcluir();
    if (!resultado) return;
    this.excluindo.set(true);
    this.erroDaExclusao.set('');
    this.resultadosService
      .excluir(resultado.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.excluindo.set(false);
          this.resultados.update(lista => lista.filter(r => r.id !== resultado.id));
          this.aExcluir.set(null);
          this.confirmacao.set('Resultado excluído.');
        },
        error: (err: unknown) => {
          this.excluindo.set(false);
          if (err instanceof HttpErrorResponse && err.status === 404) {
            this.aExcluir.set(null);
            this.aviso.set('O resultado não está mais disponível para exclusão. A lista foi atualizada.');
            this.carregar();
            return;
          }
          this.erroDaExclusao.set('Não foi possível excluir o resultado agora. Tente novamente.');
        }
      });
  }
}

function mensagemDeAbrir(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    if (err.status === 404) return 'O PDF deste resultado não foi encontrado.';
  }
  return 'Não foi possível abrir o PDF agora. Tente novamente.';
}
