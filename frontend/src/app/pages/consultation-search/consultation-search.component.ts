import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterModule } from '@angular/router';
import { EMPTY, Observable, Subject, catchError, debounceTime, distinctUntilChanged, map, merge, startWith, switchMap, tap } from 'rxjs';
import { AlvoDaBusca, RespostaDaBusca, RespostaDaBuscaDeExames, ResultadoDeExameDaBusca } from '../../models/busca-laudo.model';
import { AuthService } from '../../services/auth.service';
import { BuscaLaudoService } from '../../services/busca-laudo.service';
import { partesDoTrecho } from '../../utils/trecho';
import { ORIGEM_BUSCA } from '../../utils/atendimento';
import { indiceDestino } from '../../utils/abas';

type EstadoDaBusca = 'inicial' | 'carregando' | 'erro' | 'vazio' | 'resultados';

const TERMO_MINIMO = 3;
const ESPERA_AO_DIGITAR_MS = 400;

export const ALVOS: ReadonlyArray<{ valor: AlvoDaBusca; rotulo: string }> = [
  { valor: 'laudos', rotulo: 'Laudos' },
  { valor: 'exames', rotulo: 'Resultados de exame' }
];

@Component({
  selector: 'app-consultation-search',
  standalone: true,
  imports: [DatePipe, RouterModule],
  templateUrl: './consultation-search.component.html',
  styleUrls: ['./consultation-search.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConsultationSearchComponent implements OnInit {
  private buscaLaudo = inject(BuscaLaudoService);
  private auth = inject(AuthService);
  private destroyRef = inject(DestroyRef);
  private digitado$ = new Subject<string>();
  private novaTentativa$ = new Subject<string>();

  readonly alvos = ALVOS;
  readonly origemBusca = ORIGEM_BUSCA;
  readonly alvo = signal<AlvoDaBusca>('laudos');
  readonly termoDigitado = signal<string>('');
  readonly termoBuscado = signal<string>('');
  readonly estado = signal<EstadoDaBusca>('inicial');
  readonly resposta = signal<RespostaDaBusca | null>(null);
  readonly respostaDeExames = signal<RespostaDaBuscaDeExames | null>(null);

  readonly resultados = computed(() =>
    (this.resposta()?.resultados ?? []).map(resultado => ({ ...resultado, partes: partesDoTrecho(resultado.trecho) }))
  );
  readonly resultadosDeExames = computed(() =>
    (this.respostaDeExames()?.resultados ?? []).map(resultado => ({ ...resultado, partes: partesDoTrecho(resultado.trecho) }))
  );
  readonly mostrados = computed(() => (this.alvo() === 'laudos' ? this.resultados().length : this.resultadosDeExames().length));
  readonly total = computed(() => (this.alvo() === 'laudos' ? this.resposta()?.total : this.respostaDeExames()?.total) ?? 0);
  readonly temMais = computed(() => this.total() > this.mostrados());

  // Sair por qualquer caminho que não seja um resultado (o menu, por exemplo) começa a próxima busca do zero.
  private abriuResultado = false;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (!this.abriuResultado) this.buscaLaudo.esquecer();
    });
  }

  ngOnInit(): void {
    const lembrado = this.buscaLaudo.lembrado(this.auth.usuario()?.id ?? -1);
    this.alvo.set(lembrado.alvo);
    this.termoDigitado.set(lembrado.termo);

    merge(
      this.digitado$.pipe(
        debounceTime(ESPERA_AO_DIGITAR_MS),
        map(texto => texto.trim()),
        startWith(lembrado.termo),
        distinctUntilChanged()
      ),
      this.novaTentativa$
    )
      .pipe(
        switchMap(termo => this.buscar(termo)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  aoAbrirResultado(): void {
    this.abriuResultado = true;
  }

  aoDigitar(texto: string): void {
    this.termoDigitado.set(texto);
    this.digitado$.next(texto);
  }

  tentarDeNovo(): void {
    this.novaTentativa$.next(this.termoBuscado());
  }

  escolherAlvo(alvo: AlvoDaBusca): void {
    if (alvo === this.alvo()) return;
    this.alvo.set(alvo);
    this.novaTentativa$.next(this.termoDigitado().trim());
  }

  // Setas, Home e End trocam de aba e levam o foco junto, como no perfil do paciente.
  aoTeclarNaAba(evento: KeyboardEvent): void {
    const atual = ALVOS.findIndex(opcao => opcao.valor === this.alvo());
    const destino = indiceDestino(evento.key, atual, ALVOS.length);
    if (destino === null) return;
    evento.preventDefault();
    this.escolherAlvo(ALVOS[destino].valor);
    const lista = (evento.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    lista?.item(destino)?.focus();
  }

  nomeDoExame(resultado: ResultadoDeExameDaBusca): string {
    return resultado.titulo ?? resultado.exame_descricao ?? 'Resultado de exame';
  }

  private buscar(termo: string): Observable<unknown> {
    const usuarioId = this.auth.usuario()?.id;
    const alvo = this.alvo();
    if (usuarioId !== undefined) {
      this.buscaLaudo.lembrar(usuarioId, { termo, alvo });
    }
    this.resposta.set(null);
    this.respostaDeExames.set(null);
    if (termo.length < TERMO_MINIMO) {
      this.estado.set('inicial');
      return EMPTY;
    }

    this.termoBuscado.set(termo);
    this.estado.set('carregando');
    const pedido: Observable<RespostaDaBusca | RespostaDaBuscaDeExames> =
      alvo === 'laudos'
        ? this.buscaLaudo.buscar(termo).pipe(tap(resposta => this.resposta.set(resposta)))
        : this.buscaLaudo.buscarExames(termo).pipe(tap(resposta => this.respostaDeExames.set(resposta)));
    return pedido.pipe(
      tap(resposta => this.estado.set(resposta.resultados.length > 0 ? 'resultados' : 'vazio')),
      catchError(() => {
        this.estado.set('erro');
        return EMPTY;
      })
    );
  }
}
