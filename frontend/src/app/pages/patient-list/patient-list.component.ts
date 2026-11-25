import { Component, OnInit, signal, computed, ChangeDetectionStrategy, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, Subject, catchError, debounceTime, filter, map, merge, startWith, switchMap, tap } from 'rxjs';
import { LIMITE_DA_LISTA, OPCOES_POR_PAGINA, PatientService, TERMO_MAXIMO_DA_LISTA } from '../../services/patient.service';
import { PaginaDePacientes } from '../../models/patient.model';
import { AuthService } from '../../services/auth.service';

const ESPERA_AO_DIGITAR_MS = 400;

interface PedidoDaLista {
  termo: string;
  offset: number;
  rolarAoTopo?: boolean;
}

@Component({
  selector: 'app-patient-list',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './patient-list.component.html',
  styleUrls: ['./patient-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PatientListComponent implements OnInit {
  private patientService = inject(PatientService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private digitado$ = new Subject<string>();
  private pedido$ = new Subject<PedidoDaLista>();
  private topoDaLista = viewChild<ElementRef<HTMLElement>>('topoDaLista');

  // o administrador vê só o cadastro: sem as colunas de consultas, que já são dado clínico
  readonly administrador = inject(AuthService).papel() === 'administrador';
  readonly opcoesPorPagina = OPCOES_POR_PAGINA;
  readonly termoMaximo = TERMO_MAXIMO_DA_LISTA;
  readonly termoDigitado = signal<string>('');
  readonly termoBuscado = signal<string>('');
  readonly offset = signal<number>(0);
  readonly porPagina = signal<number>(LIMITE_DA_LISTA);
  readonly pagina = signal<PaginaDePacientes | null>(null);
  readonly isLoading = signal<boolean>(true);
  readonly hasError = signal<boolean>(false);

  readonly patients = computed(() => this.pagina()?.resultados ?? []);
  readonly total = computed(() => this.pagina()?.total ?? 0);
  readonly temAnterior = computed(() => this.offset() > 0);
  readonly temProxima = computed(() => this.offset() + this.porPagina() < this.total());
  readonly mostraPorPagina = computed(() => this.total() > OPCOES_POR_PAGINA[0]);
  readonly resumo = computed(() => {
    const primeiro = this.offset() + 1;
    const ultimo = this.offset() + this.patients().length;
    const faixa = ultimo > primeiro ? `${primeiro}–${ultimo}` : `${primeiro}`;
    return `${faixa} de ${this.total()} ${this.total() === 1 ? 'paciente' : 'pacientes'}`;
  });

  ngOnInit(): void {
    merge(
      this.digitado$.pipe(
        debounceTime(ESPERA_AO_DIGITAR_MS),
        map(texto => texto.trim()),
        filter(termo => termo !== this.termoBuscado()),
        map((termo): PedidoDaLista => ({ termo, offset: 0 }))
      ),
      this.pedido$
    )
      .pipe(
        startWith<PedidoDaLista>({ termo: '', offset: 0 }),
        switchMap(pedido => this.carregar(pedido)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  aoDigitar(texto: string): void {
    this.termoDigitado.set(texto);
    this.digitado$.next(texto);
  }

  paginaAnterior(): void {
    if (!this.temAnterior()) return;
    this.pedido$.next({ termo: this.termoBuscado(), offset: Math.max(0, this.offset() - this.porPagina()), rolarAoTopo: true });
  }

  proximaPagina(): void {
    if (!this.temProxima()) return;
    this.pedido$.next({ termo: this.termoBuscado(), offset: this.offset() + this.porPagina(), rolarAoTopo: true });
  }

  // Trocar o tamanho muda o que cada página contém: volta para a primeira, com o mesmo termo.
  escolherPorPagina(valor: string): void {
    const quantos = Number(valor);
    if (!OPCOES_POR_PAGINA.includes(quantos) || quantos === this.porPagina()) return;
    this.porPagina.set(quantos);
    this.pedido$.next({ termo: this.termoBuscado(), offset: 0 });
  }

  abrir(id: number | undefined): void {
    // o routerLink da linha só escuta o clique; o Enter da linha focada abre o mesmo perfil
    if (id === undefined) return;
    this.router.navigate(['/patients', id]);
  }

  loadPatients(): void {
    this.pedido$.next({ termo: this.termoBuscado(), offset: this.offset() });
  }

  private carregar(pedido: PedidoDaLista): Observable<unknown> {
    // a página anterior continua na tela enquanto a próxima chega, para o foco não sair do botão; um termo novo começa do zero
    if (pedido.termo !== this.termoBuscado()) {
      this.pagina.set(null);
    }
    this.termoBuscado.set(pedido.termo);
    this.offset.set(pedido.offset);
    this.isLoading.set(true);
    this.hasError.set(false);
    return this.patientService.buscarPacientes(pedido.termo, pedido.offset, this.porPagina()).pipe(
      tap(pagina => this.aoReceber(pedido, pagina)),
      catchError(() => {
        this.hasError.set(true);
        this.isLoading.set(false);
        return EMPTY;
      })
    );
  }

  private aoReceber(pedido: PedidoDaLista, pagina: PaginaDePacientes): void {
    // a lista encolheu entre uma página e outra (cadastro excluído): volta para a última página que ainda existe
    if (pagina.resultados.length === 0 && pedido.offset > 0 && pagina.total > 0) {
      const ultimaPagina = Math.floor((pagina.total - 1) / this.porPagina()) * this.porPagina();
      this.pedido$.next({ termo: pedido.termo, offset: ultimaPagina, rolarAoTopo: pedido.rolarAoTopo });
      return;
    }
    this.pagina.set(pagina);
    this.isLoading.set(false);
    if (pedido.rolarAoTopo) {
      this.topoDaLista()?.nativeElement.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    }
  }
}
