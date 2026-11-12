import { ChangeDetectionStrategy, Component, DestroyRef, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { MENSAGEM_SEM_PRONTUARIO, MeService, semProntuario } from '../../services/me.service';
import { AbrirPdfService } from '../../services/abrir-pdf.service';
import { MeuPedidoDeExame, MeuResultadoDeExame } from '../../models/me.model';
import { ExamRequestItem } from '../../models/exam.model';
import { mensagemDeAbrir, mensagemDoEnvio, tamanhoLegivel, validarArquivoPdf } from '../../utils/arquivo-pdf';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'erro';

interface OpcaoDeExame {
  id: number;
  rotulo: string;
}

@Component({
  selector: 'app-meus-exames',
  standalone: true,
  imports: [DatePipe, NgTemplateOutlet],
  templateUrl: './meus-exames.component.html',
  styleUrls: ['./meus-exames.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MeusExamesComponent implements OnInit {
  private readonly me = inject(MeService);
  private readonly abrirPdf = inject(AbrirPdfService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly datas = new DatePipe(inject(LOCALE_ID));

  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;

  readonly estado = signal<Estado>('carregando');
  readonly pedidos = signal<MeuPedidoDeExame[]>([]);
  readonly resultados = signal<MeuResultadoDeExame[]>([]);
  readonly aviso = signal('');
  readonly confirmacao = signal('');
  readonly abrindo = signal<number | null>(null);

  readonly envioAberto = signal(false);
  readonly exameDoEnvio = signal<number | null>(null);
  readonly arquivo = signal<File | null>(null);
  readonly titulo = signal('');
  readonly enviando = signal(false);
  readonly erroDoEnvio = signal('');

  readonly aExcluir = signal<MeuResultadoDeExame | null>(null);
  readonly excluindo = signal(false);
  readonly erroDaExclusao = signal('');
  readonly exclusaoRecusada = signal(false);

  readonly resultadosPorExame = computed(() => {
    const mapa = new Map<number, MeuResultadoDeExame[]>();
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
    this.estado.set('carregando');
    forkJoin({ pedidos: this.me.meusPedidos(), resultados: this.me.meusResultados() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ pedidos, resultados }) => {
          this.pedidos.set(pedidos);
          this.resultados.set(resultados);
          this.estado.set('pronto');
        },
        error: (err: unknown) => this.estado.set(semProntuario(err) ? 'sem-prontuario' : 'erro')
      });
  }

  resultadosDo(exame: ExamRequestItem): MeuResultadoDeExame[] {
    return this.resultadosPorExame().get(exame.id) ?? [];
  }

  nomeDoResultado(resultado: MeuResultadoDeExame, avulso: boolean): string {
    if (resultado.titulo) return resultado.titulo;
    if (avulso && resultado.exame_descricao) return resultado.exame_descricao;
    return resultado.nome_original;
  }

  origemDoResultado(resultado: MeuResultadoDeExame): string {
    return resultado.enviado_pelo_paciente ? 'Enviado por você' : 'Anexado pela clínica';
  }

  podeExcluir(resultado: MeuResultadoDeExame): boolean {
    return resultado.enviado_pelo_paciente && resultado.exam_request_item_id === null;
  }

  tamanho(resultado: MeuResultadoDeExame): string {
    return tamanhoLegivel(resultado.tamanho_bytes);
  }

  abrir(resultado: MeuResultadoDeExame): void {
    this.aviso.set('');
    this.abrindo.set(resultado.id);
    this.abrirPdf
      .abrir(this.me.arquivoDoResultado(resultado.id), `resultado-exame-${resultado.id}.pdf`)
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
    this.me
      .enviarResultado({ arquivo, titulo: this.titulo(), examRequestItemId: this.exameDoEnvio() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: resultado => {
          this.enviando.set(false);
          this.resultados.update(lista => [resultado, ...lista]);
          this.envioAberto.set(false);
          this.confirmacao.set('Resultado enviado. A clínica já pode vê-lo.');
        },
        error: (err: unknown) => {
          this.enviando.set(false);
          this.erroDoEnvio.set(mensagemDoEnvio(err));
        }
      });
  }

  pedirExclusao(resultado: MeuResultadoDeExame): void {
    this.aviso.set('');
    this.confirmacao.set('');
    this.erroDaExclusao.set('');
    this.exclusaoRecusada.set(false);
    this.aExcluir.set(resultado);
  }

  cancelarExclusao(): void {
    if (this.excluindo()) return;
    this.aExcluir.set(null);
  }

  excluir(): void {
    const resultado = this.aExcluir();
    if (!resultado || this.exclusaoRecusada()) return;
    this.excluindo.set(true);
    this.erroDaExclusao.set('');
    this.me
      .excluirResultado(resultado.id)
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
          if (err instanceof HttpErrorResponse && err.status === 409) {
            this.exclusaoRecusada.set(true);
            this.erroDaExclusao.set(detalheDoErro(err) ?? 'Este resultado não pode ser excluído.');
            return;
          }
          if (err instanceof HttpErrorResponse && err.status === 404) {
            this.aExcluir.set(null);
            this.aviso.set('O resultado não está mais disponível. A lista foi atualizada.');
            this.carregar();
            return;
          }
          this.erroDaExclusao.set('Não foi possível excluir o resultado agora. Tente novamente.');
        }
      });
  }
}

function detalheDoErro(err: HttpErrorResponse): string | null {
  const corpo: unknown = err.error;
  if (typeof corpo === 'object' && corpo !== null && 'detail' in corpo && typeof corpo.detail === 'string') return corpo.detail;
  return null;
}
