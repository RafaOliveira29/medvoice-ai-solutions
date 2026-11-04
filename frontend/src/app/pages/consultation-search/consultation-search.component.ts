import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterModule } from '@angular/router';
import { EMPTY, Observable, Subject, catchError, debounceTime, distinctUntilChanged, map, merge, startWith, switchMap, tap } from 'rxjs';
import { RespostaDaBusca } from '../../models/busca-laudo.model';
import { AuthService } from '../../services/auth.service';
import { BuscaLaudoService } from '../../services/busca-laudo.service';
import { partesDoTrecho } from '../../utils/trecho';

type EstadoDaBusca = 'inicial' | 'carregando' | 'erro' | 'vazio' | 'resultados';

const TERMO_MINIMO = 3;
const ESPERA_AO_DIGITAR_MS = 400;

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

  readonly termoDigitado = signal<string>('');
  readonly termoBuscado = signal<string>('');
  readonly estado = signal<EstadoDaBusca>('inicial');
  readonly resposta = signal<RespostaDaBusca | null>(null);

  readonly resultados = computed(() =>
    (this.resposta()?.resultados ?? []).map(resultado => ({ ...resultado, partes: partesDoTrecho(resultado.trecho) }))
  );
  readonly total = computed(() => this.resposta()?.total ?? 0);
  readonly temMais = computed(() => this.total() > this.resultados().length);

  ngOnInit(): void {
    const lembrado = this.buscaLaudo.termoLembrado(this.auth.usuario()?.id ?? -1);
    this.termoDigitado.set(lembrado);

    merge(
      this.digitado$.pipe(
        debounceTime(ESPERA_AO_DIGITAR_MS),
        map(texto => texto.trim()),
        startWith(lembrado),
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

  aoDigitar(texto: string): void {
    this.termoDigitado.set(texto);
    this.digitado$.next(texto);
  }

  tentarDeNovo(): void {
    this.novaTentativa$.next(this.termoBuscado());
  }

  private buscar(termo: string): Observable<RespostaDaBusca> {
    const usuarioId = this.auth.usuario()?.id;
    if (usuarioId !== undefined) {
      this.buscaLaudo.lembrar(usuarioId, termo);
    }
    this.resposta.set(null);
    if (termo.length < TERMO_MINIMO) {
      this.estado.set('inicial');
      return EMPTY;
    }

    this.termoBuscado.set(termo);
    this.estado.set('carregando');
    return this.buscaLaudo.buscar(termo).pipe(
      tap(resposta => {
        this.resposta.set(resposta);
        this.estado.set(resposta.resultados.length > 0 ? 'resultados' : 'vazio');
      }),
      catchError(() => {
        this.estado.set('erro');
        return EMPTY;
      })
    );
  }
}
