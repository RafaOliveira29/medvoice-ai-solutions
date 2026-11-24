import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, debounceTime, map, switchMap } from 'rxjs';
import { PatientService, TERMO_MAXIMO_DA_LISTA } from '../../services/patient.service';

export interface PacienteEscolhido {
  id: number;
  nome: string;
}

type Estado = 'parado' | 'buscando' | 'pronto' | 'erro';

export const ESPERA_DA_BUSCA_MS = 300;
export const MINIMO_DE_LETRAS = 2;
export const MAXIMO_DE_SUGESTOES = 8;

let proximoId = 0;

@Component({
  selector: 'app-busca-de-paciente',
  standalone: true,
  templateUrl: './busca-de-paciente.component.html',
  styleUrls: ['./busca-de-paciente.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BuscaDePacienteComponent {
  readonly rotuloVisivel = input<boolean>(true);
  readonly escolher = output<PacienteEscolhido>();

  private readonly pacientes = inject(PatientService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campo');
  private readonly termos = new Subject<string>();

  readonly idDoCampo = `busca-de-paciente-${++proximoId}`;
  readonly idDaLista = `${this.idDoCampo}-lista`;
  readonly termoMaximo = TERMO_MAXIMO_DA_LISTA;

  readonly termo = signal<string>('');
  readonly sugestoes = signal<readonly PacienteEscolhido[]>([]);
  readonly estado = signal<Estado>('parado');
  readonly emFoco = signal<boolean>(false);
  readonly ativo = signal<number>(-1);

  readonly aberta = computed(() => this.emFoco() && this.estado() !== 'parado');
  readonly idAtivo = computed(() => (this.aberta() && this.ativo() >= 0 ? `${this.idDaLista}-${this.ativo()}` : null));
  readonly aviso = computed(() => {
    switch (this.estado()) {
      case 'buscando':
        return 'Buscando pacientes...';
      case 'erro':
        return 'Não foi possível buscar os pacientes. Tente digitar de novo.';
      case 'pronto':
        return this.sugestoes().length === 0 ? 'Nenhum paciente encontrado.' : '';
      default:
        return '';
    }
  });

  constructor() {
    this.termos
      .pipe(
        map(termo => termo.trim()),
        debounceTime(ESPERA_DA_BUSCA_MS),
        switchMap(termo => {
          if (termo.length < MINIMO_DE_LETRAS) {
            this.limparSugestoes();
            return EMPTY;
          }
          this.estado.set('buscando');
          return this.pacientes.buscarPacientes(termo, 0, MAXIMO_DE_SUGESTOES).pipe(
            map(pagina => pagina.resultados.flatMap(paciente => (paciente.id === undefined ? [] : [{ id: paciente.id, nome: paciente.name }]))),
            catchError(() => {
              this.sugestoes.set([]);
              this.ativo.set(-1);
              this.estado.set('erro');
              return EMPTY;
            })
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(lista => {
        this.sugestoes.set(lista);
        this.ativo.set(-1);
        this.estado.set('pronto');
      });
  }

  focar(): void {
    this.campo()?.nativeElement.focus();
  }

  aoDigitar(texto: string): void {
    this.termo.set(texto);
    this.emFoco.set(true);
    this.termos.next(texto);
  }

  aoTeclar(evento: KeyboardEvent): void {
    const total = this.sugestoes().length;
    switch (evento.key) {
      case 'ArrowDown':
        if (total === 0) return;
        evento.preventDefault();
        this.emFoco.set(true);
        this.ativo.update(atual => Math.min(atual + 1, total - 1));
        return;
      case 'ArrowUp':
        if (total === 0) return;
        evento.preventDefault();
        this.ativo.update(atual => Math.max(atual - 1, 0));
        return;
      case 'Enter': {
        const escolhido = this.aberta() ? this.sugestoes()[this.ativo()] : undefined;
        if (escolhido === undefined) return;
        evento.preventDefault();
        this.selecionar(escolhido);
        return;
      }
      case 'Escape':
        if (!this.aberta()) return;
        evento.preventDefault();
        this.emFoco.set(false);
        return;
    }
  }

  selecionar(paciente: PacienteEscolhido): void {
    this.termo.set('');
    this.termos.next('');
    this.limparSugestoes();
    this.escolher.emit(paciente);
  }

  private limparSugestoes(): void {
    this.sugestoes.set([]);
    this.ativo.set(-1);
    this.estado.set('parado');
  }
}
