import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, switchMap } from 'rxjs';
import { AdminService } from '../../services/admin.service';
import { AdminUser, DIAS_DA_SEMANA, HorariosDoMedico, JanelaDeAtendimento } from '../../models/admin.model';
import { detalheDoErro } from '../../utils/arquivo-pdf';
import { camposRecusados } from '../../utils/erro-422';

type Estado = 'carregando' | 'erro' | 'pronto' | 'fora-do-painel';

export interface Turno {
  id: number;
  inicio: string;
  fim: string;
}

export type HorasDoTurno = Omit<Turno, 'id'>;

interface Copia {
  origem: number;
  texto: string;
}

const DURACAO_MINIMA = 10;
const DURACAO_MAXIMA = 240;
const DURACAO_PADRAO = 30;
const PRIMEIRO_TURNO: HorasDoTurno = { inicio: '08:00', fim: '12:00' };
const TURNO_NOVO_MIN = 240;
const FIM_DO_DIA = '23:59';
const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIAS_UTEIS = 5;

export function minutosDa(hora: string): number {
  const [horas, minutos] = hora.split(':').map(Number);
  return horas * 60 + minutos;
}

function horaDe(minutos: number): string {
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
}

export function proximoTurno(turnos: readonly HorasDoTurno[]): HorasDoTurno | null {
  if (turnos.length === 0) return PRIMEIRO_TURNO;
  if (turnos.some(turno => !HORA_VALIDA.test(turno.fim))) return null;
  const inicio = Math.max(...turnos.map(turno => minutosDa(turno.fim)));
  const fim = Math.min(inicio + TURNO_NOVO_MIN, minutosDa(FIM_DO_DIA));
  return fim > inicio ? { inicio: horaDe(inicio), fim: horaDe(fim) } : null;
}

// o turno precisa caber ao menos uma consulta inteira; início depois do fim é recusado pelo servidor, e não é "curto"
export function turnoCurto(turno: HorasDoTurno, duracao: number): boolean {
  if (!HORA_VALIDA.test(turno.inicio) || !HORA_VALIDA.test(turno.fim)) return false;
  const tamanho = minutosDa(turno.fim) - minutosDa(turno.inicio);
  return tamanho > 0 && tamanho < duracao;
}

export function duracaoValida(duracao: number | null): duracao is number {
  return duracao !== null && Number.isInteger(duracao) && duracao >= DURACAO_MINIMA && duracao <= DURACAO_MAXIMA;
}

export function listaDeDias(dias: readonly number[]): string {
  const nomes = [...dias].sort((a, b) => a - b).map(dia => DIAS_DA_SEMANA[dia].toLowerCase());
  if (nomes.length <= 1) return nomes.join('');
  return `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
}

export function marcacaoPadrao(origem: number): boolean[] {
  return DIAS_DA_SEMANA.map((_, dia) => dia < DIAS_UTEIS && dia !== origem);
}

function horasValidas(turno: HorasDoTurno): boolean {
  return HORA_VALIDA.test(turno.inicio) && HORA_VALIDA.test(turno.fim);
}

function semDias(): Turno[][] {
  return DIAS_DA_SEMANA.map(() => []);
}

@Component({
  selector: 'app-admin-horarios',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './admin-horarios.component.html',
  styleUrls: ['./admin-horarios.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminHorariosComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private proximoId = 1;

  readonly nomesDosDias = DIAS_DA_SEMANA;
  readonly contaId = Number(this.route.snapshot.paramMap.get('id'));

  readonly estado = signal<Estado>('carregando');
  readonly conta = signal<AdminUser | null>(null);
  readonly erroAoCarregar = signal<string>('');
  readonly duracao = signal<number | null>(DURACAO_PADRAO);
  readonly dias = signal<Turno[][]>(semDias());
  readonly salvando = signal<boolean>(false);
  readonly erro = signal<string>('');
  readonly salvo = signal<boolean>(false);
  readonly tentouSalvar = signal<boolean>(false);
  readonly replicando = signal<number | null>(null);
  readonly marcados = signal<boolean[]>(DIAS_DA_SEMANA.map(() => false));
  readonly copia = signal<Copia | null>(null);

  readonly duracaoOk = computed(() => duracaoValida(this.duracao()));
  readonly totalDeTurnos = computed(() => this.dias().reduce((total, turnos) => total + turnos.length, 0));
  readonly proximos = computed(() => this.dias().map(proximoTurno));

  readonly curtos = computed(() => {
    const duracao = this.duracao();
    if (!duracaoValida(duracao)) return new Set<number>();
    return new Set(this.dias().flat().filter(turno => turnoCurto(turno, duracao)).map(turno => turno.id));
  });

  readonly incompleto = computed(() => this.dias().flat().some(turno => !horasValidas(turno)));
  readonly podeReplicar = computed(() => this.dias().map(turnos => turnos.length > 0 && turnos.every(horasValidas)));
  readonly algumMarcado = computed(() => this.marcados().some(Boolean));

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    this.estado.set('carregando');
    this.adminService
      .verConta(this.contaId)
      .pipe(
        switchMap(conta => {
          this.conta.set(conta);
          if (conta.role !== 'medico') {
            this.estado.set('fora-do-painel');
            return EMPTY;
          }
          return this.adminService.verHorarios(conta.id);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: grade => {
          this.aplicar(grade);
          this.estado.set('pronto');
        },
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse && err.status === 409) {
            this.estado.set('fora-do-painel');
            return;
          }
          this.erroAoCarregar.set(err instanceof HttpErrorResponse && err.status === 404 ? 'Conta não encontrada.' : 'Não foi possível carregar os horários.');
          this.estado.set('erro');
        }
      });
  }

  rotuloDoTurno(dia: number, indice: number): string {
    return `turno ${indice + 1} de ${DIAS_DA_SEMANA[dia].toLowerCase()}`;
  }

  horaInvalida(hora: string): boolean {
    return this.tentouSalvar() && !HORA_VALIDA.test(hora);
  }

  alterarDuracao(valor: string): void {
    this.duracao.set(valor.trim() === '' ? null : Number(valor));
    this.salvo.set(false);
    this.copia.set(null);
  }

  alterarHora(dia: number, id: number, campo: 'inicio' | 'fim', valor: string): void {
    this.mudarDia(dia, turnos => turnos.map(turno => (turno.id === id ? { ...turno, [campo]: valor } : turno)));
  }

  adicionarTurno(dia: number): void {
    const novo = this.proximos()[dia];
    if (novo === null) return;
    this.mudarDia(dia, turnos => [...turnos, { id: this.proximoId++, ...novo }]);
  }

  removerTurno(dia: number, id: number): void {
    this.mudarDia(dia, turnos => turnos.filter(turno => turno.id !== id));
  }

  abrirReplica(dia: number): void {
    if (!this.podeReplicar()[dia] || this.salvando()) return;
    this.replicando.set(dia);
    this.marcados.set(marcacaoPadrao(dia));
    afterNextRender(() => this.focar(`replicar-grupo-${dia}`), { injector: this.injector });
  }

  marcar(dia: number, marcado: boolean): void {
    this.marcados.update(marcados => marcados.map((atual, indice) => (indice === dia ? marcado : atual)));
  }

  aplicarReplica(): void {
    const origem = this.replicando();
    if (origem === null || !this.podeReplicar()[origem] || !this.algumMarcado() || this.salvando()) return;
    const destinos = this.marcados().flatMap((marcado, dia) => (marcado && dia !== origem ? [dia] : []));
    const modelo = this.dias()[origem];
    this.mudarDias(dias => dias.map((turnos, dia) => (destinos.includes(dia) ? modelo.map(({ inicio, fim }) => ({ id: this.proximoId++, inicio, fim })) : turnos)));
    this.copia.set({ origem, texto: `Turnos de ${DIAS_DA_SEMANA[origem].toLowerCase()} copiados para ${listaDeDias(destinos)}. Salve para gravar.` });
    this.fecharReplica(origem);
  }

  cancelarReplica(): void {
    const origem = this.replicando();
    if (origem !== null) this.fecharReplica(origem);
  }

  salvar(evento: Event): void {
    evento.preventDefault();
    if (this.salvando()) return;
    const duracao = this.duracao();
    if (!duracaoValida(duracao) || this.incompleto()) {
      this.tentouSalvar.set(true);
      return;
    }
    this.salvando.set(true);
    this.erro.set('');
    this.salvo.set(false);
    this.copia.set(null);
    const janelas: JanelaDeAtendimento[] = this.dias().flatMap((turnos, dia) => turnos.map(turno => ({ dia_semana: dia, hora_inicio: turno.inicio, hora_fim: turno.fim })));
    this.adminService
      .definirHorarios(this.contaId, { duracao_consulta_min: duracao, janelas })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: grade => {
          this.aplicar(grade);
          this.salvando.set(false);
          this.tentouSalvar.set(false);
          this.salvo.set(true);
        },
        error: (err: unknown) => {
          this.salvando.set(false);
          this.erro.set(mensagemDeErro(err));
        }
      });
  }

  private mudarDia(dia: number, mudanca: (turnos: Turno[]) => Turno[]): void {
    this.mudarDias(dias => dias.map((turnos, indice) => (indice === dia ? mudanca(turnos) : turnos)));
  }

  private mudarDias(mudanca: (dias: Turno[][]) => Turno[][]): void {
    this.dias.update(mudanca);
    this.salvo.set(false);
    this.copia.set(null);
  }

  private fecharReplica(origem: number): void {
    this.replicando.set(null);
    afterNextRender(() => this.focar(`replicar-${origem}`), { injector: this.injector });
  }

  private focar(id: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(`#${id}`)?.focus();
  }

  private aplicar(grade: HorariosDoMedico): void {
    const dias = semDias();
    for (const janela of grade.janelas) {
      dias[janela.dia_semana]?.push({ id: this.proximoId++, inicio: janela.hora_inicio.slice(0, 5), fim: janela.hora_fim.slice(0, 5) });
    }
    this.dias.set(dias);
    this.duracao.set(grade.duracao_consulta_min);
  }
}

function mensagemDeErro(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    if (err.status === 422) {
      return camposRecusados(err).includes('duracao_consulta_min')
        ? 'O servidor não aceitou a duração da consulta (10 a 240 minutos). Confira e tente de novo.'
        : 'Algum dado não foi aceito pelo servidor. Confira os horários e tente de novo.';
    }
    const detalhe = detalheDoErro(err);
    if ((err.status === 400 || err.status === 409) && detalhe) return detalhe;
    if (err.status === 404) return 'Esta conta não existe mais.';
  }
  return 'Não foi possível salvar os horários agora. Tente novamente.';
}
