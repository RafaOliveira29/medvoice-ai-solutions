import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild
} from '@angular/core';
import { NgFor, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, interval } from 'rxjs';
import { AgendaMesComponent } from '../../components/agenda-mes/agenda-mes.component';
import { AgendaSemanaComponent } from '../../components/agenda-semana/agenda-semana.component';
import { AppointmentCardComponent } from '../../components/appointment-card/appointment-card.component';
import { FaixaDeDiasComponent } from '../../components/faixa-de-dias/faixa-de-dias.component';
import { AuthService } from '../../services/auth.service';
import { AppointmentService } from '../../services/appointment.service';
import { DoctorService } from '../../services/doctor.service';
import { MENSAGEM_SEM_PRONTUARIO, semProntuario } from '../../services/me.service';
import { Appointment, CONTAM_NA_AGENDA, StatusPorAcao } from '../../models/appointment.model';
import { Medico, ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { Papel } from '../../models/enums';
import {
  dataLocal,
  diaDaSemanaCurto,
  diaEMes,
  diaLocalDe,
  diasDaSemana,
  diasDoMes,
  ehDiaValido,
  intervaloDaSemana,
  mesEAno,
  mesmoDiaLocal,
  somarDias,
  somarMeses
} from '../../utils/data-local';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'sem-medicos' | 'erro';
export type Visao = 'dia' | 'semana' | 'mes';

interface OpcaoDeVisao {
  valor: Visao;
  rotulo: string;
}

interface Navegacao {
  andar: (dia: string, sentido: 1 | -1) => string;
  anterior: string;
  proximo: string;
}

const VISOES: readonly OpcaoDeVisao[] = [
  { valor: 'dia', rotulo: 'Dia' },
  { valor: 'semana', rotulo: 'Semana' },
  { valor: 'mes', rotulo: 'Mês' }
];

const NAVEGACAO: Record<Visao, Navegacao> = {
  dia: { andar: (dia, sentido) => somarDias(dia, sentido), anterior: 'Dia anterior', proximo: 'Próximo dia' },
  semana: { andar: (dia, sentido) => somarDias(dia, 7 * sentido), anterior: 'Semana anterior', proximo: 'Próxima semana' },
  mes: { andar: (dia, sentido) => somarMeses(dia, sentido), anterior: 'Mês anterior', proximo: 'Próximo mês' }
};

const TITULO_POR_PAPEL: Record<Exclude<Papel, 'administrador'>, string> = {
  medico: 'Agenda',
  recepcionista: 'Agenda geral',
  paciente: 'Meus agendamentos'
};

const RELOGIO_MS = 60_000;

@Component({
  selector: 'app-agenda',
  standalone: true,
  imports: [NgFor, NgTemplateOutlet, RouterLink, AgendaMesComponent, AgendaSemanaComponent, AppointmentCardComponent, FaixaDeDiasComponent],
  templateUrl: './agenda.component.html',
  styleUrls: ['./agenda.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgendaComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly rota = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly agenda = inject(AppointmentService);
  private readonly medicosService = inject(DoctorService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly tituloDoDia = viewChild<ElementRef<HTMLElement>>('tituloDoDia');
  private carregamento: Subscription | null = null;
  private periodoCarregado: string | null = null;

  readonly papel = this.auth.papel;
  readonly titulo = computed(() => {
    const papel = this.papel();
    return papel === null || papel === 'administrador' ? '' : TITULO_POR_PAPEL[papel];
  });
  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;
  readonly rotuloEspecialidade = ROTULO_ESPECIALIDADE;
  readonly visoes = VISOES;
  readonly temVisoes = computed(() => this.papel() === 'medico' || this.papel() === 'recepcionista');

  agora = signal<Date>(new Date());
  diaSelecionado = signal<string>(this.diaPedido() ?? dataLocal(new Date()));
  visao = signal<Visao>(this.visaoPedida());
  medicoId = signal<number | null>(null);
  medicos = signal<Medico[]>([]);
  medicosProntos = signal<boolean>(false);
  medicosFalharam = signal<boolean>(false);
  estado = signal<Estado>('carregando');
  agendamentos = signal<Appointment[]>([]);
  emAndamento = signal<ReadonlySet<number>>(new Set());
  aviso = signal<string>('');

  readonly hoje = computed(() => dataLocal(this.agora()));
  readonly semana = computed(() => diasDaSemana(this.diaSelecionado()));
  readonly rotuloDoDia = computed(() => `${diaDaSemanaCurto(this.diaSelecionado())}, ${diaEMes(this.diaSelecionado())}`);
  readonly periodo = computed<readonly [string, string]>(() => {
    if (this.visao() === 'mes') {
      const dias = diasDoMes(this.diaSelecionado());
      return [dias[0], dias[dias.length - 1]];
    }
    const semana = this.semana();
    return [semana[0], semana[6]];
  });
  readonly rotuloDoPeriodo = computed(() => {
    const visao = this.visao();
    if (visao === 'mes') return mesEAno(this.diaSelecionado());
    return visao === 'semana' ? intervaloDaSemana(this.diaSelecionado()) : this.rotuloDoDia();
  });
  readonly navegacao = computed(() => NAVEGACAO[this.visao()]);
  readonly mensagemSemMedicos = computed(() => `Nenhum médico cadastrado para mostrar ${this.visao() === 'mes' ? 'o mês' : 'a semana'}.`);
  // Semana e mês da recepção são de um médico só: somar agendas mostraria horários de pessoas diferentes como se fossem um.
  readonly exigeMedico = computed(() => this.papel() === 'recepcionista' && this.visao() !== 'dia');

  readonly contagem = computed(() =>
    this.agendamentos()
      .filter(agendamento => CONTAM_NA_AGENDA.includes(agendamento.status))
      .reduce<Record<string, number>>((porDia, agendamento) => {
        const dia = diaLocalDe(agendamento.inicio);
        porDia[dia] = (porDia[dia] ?? 0) + 1;
        return porDia;
      }, {})
  );

  readonly doDia = computed(() =>
    this.agendamentos()
      .filter(agendamento => mesmoDiaLocal(agendamento.inicio, this.diaSelecionado()))
      .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime())
  );

  ngOnInit(): void {
    interval(RELOGIO_MS)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.agora.set(new Date()));
    if (this.papel() === 'recepcionista') {
      this.carregarMedicos();
    }
    this.carregar();
  }

  carregar(): void {
    if (!this.escolherMedicoDaVisao()) return;
    const [inicio, fim] = this.periodo();
    const periodo = this.chaveDoPeriodo();
    this.carregamento?.unsubscribe();
    this.estado.set('carregando');
    this.aviso.set('');
    this.carregamento = this.agenda.listar(inicio, fim, this.medicoId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: agendamentos => {
          this.agendamentos.set(agendamentos);
          this.periodoCarregado = periodo;
          this.estado.set('pronto');
        },
        error: (err: unknown) => {
          this.periodoCarregado = null;
          this.estado.set(this.papel() === 'paciente' && semProntuario(err) ? 'sem-prontuario' : 'erro');
        }
      });
  }

  tentarNovamente(): void {
    if (this.medicosFalharam()) this.carregarMedicos();
    this.carregar();
  }

  escolherDia(dia: string): void {
    this.diaSelecionado.set(dia);
    this.gravarNaUrl();
    this.recarregarSeMudou();
  }

  escolherVisao(visao: Visao): void {
    if (!this.temVisoes() || visao === this.visao()) return;
    this.visao.set(visao);
    this.gravarNaUrl();
    this.recarregarSeMudou();
  }

  // Na Semana e no Mês o dia tocado abre embaixo da grade; o foco desce até ele para quem usa teclado ou leitor de tela.
  mostrarDia(dia: string): void {
    this.escolherDia(dia);
    afterNextRender(() => this.tituloDoDia()?.nativeElement.focus(), { injector: this.injector });
  }

  anterior(): void {
    this.escolherDia(this.navegacao().andar(this.diaSelecionado(), -1));
  }

  proximo(): void {
    this.escolherDia(this.navegacao().andar(this.diaSelecionado(), 1));
  }

  irParaHoje(): void {
    this.escolherDia(this.hoje());
  }

  aoEscolherData(evento: Event): void {
    const valor = (evento.target as HTMLInputElement).value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      this.escolherDia(valor);
    }
  }

  aoEscolherMedico(evento: Event): void {
    const valor = (evento.target as HTMLSelectElement).value;
    this.medicoId.set(valor === '' ? null : Number(valor));
    this.carregar();
  }

  confirmar(agendamento: Appointment): void {
    this.mudarStatus(agendamento, 'confirmado');
  }

  cancelar(agendamento: Appointment): void {
    this.mudarStatus(agendamento, 'cancelado');
  }

  marcarFalta(agendamento: Appointment): void {
    this.mudarStatus(agendamento, 'faltou');
  }

  porId(_indice: number, agendamento: Appointment): number {
    return agendamento.id;
  }

  // O badge muda na hora; se o servidor recusar, o cartão volta ao que era e a recusa aparece acima da lista.
  private mudarStatus(agendamento: Appointment, status: StatusPorAcao): void {
    if (this.emAndamento().has(agendamento.id)) return;
    this.aviso.set('');
    this.substituir({ ...agendamento, status });
    this.marcarEmAndamento(agendamento.id, true);
    this.agenda.mudarStatus(agendamento.id, status)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: atualizado => {
          this.substituir(atualizado);
          this.marcarEmAndamento(agendamento.id, false);
        },
        error: (err: unknown) => {
          this.substituir(agendamento);
          this.marcarEmAndamento(agendamento.id, false);
          this.aviso.set(mensagemDaRecusa(err));
        }
      });
  }

  private carregarMedicos(): void {
    this.medicosFalharam.set(false);
    this.medicosService.listar()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: medicos => {
          this.medicos.set(medicos);
          this.medicosProntos.set(true);
          if (this.exigeMedico() && this.medicoId() === null) this.carregar();
        },
        error: () => {
          this.medicos.set([]);
          this.medicosFalharam.set(true);
          if (this.exigeMedico() && this.medicoId() === null) this.estado.set('erro');
        }
      });
  }

  private escolherMedicoDaVisao(): boolean {
    if (!this.exigeMedico() || this.medicoId() !== null) return true;
    const primeiro = this.medicos()[0];
    if (primeiro !== undefined) {
      this.medicoId.set(primeiro.id);
      return true;
    }
    this.carregamento?.unsubscribe();
    this.periodoCarregado = null;
    this.estado.set(this.medicosFalharam() ? 'erro' : this.medicosProntos() ? 'sem-medicos' : 'carregando');
    return false;
  }

  private recarregarSeMudou(): void {
    if (this.exigeMedico() && this.medicoId() === null) {
      this.carregar();
      return;
    }
    if (this.chaveDoPeriodo() !== this.periodoCarregado) this.carregar();
  }

  private chaveDoPeriodo(): string {
    const [inicio, fim] = this.periodo();
    return `${inicio}|${fim}|${this.medicoId() ?? ''}`;
  }

  // Hoje e a visão Dia são o padrão e ficam fora da URL; o paciente não tem visões.
  private gravarNaUrl(): void {
    const dia = this.diaSelecionado() === this.hoje() ? null : this.diaSelecionado();
    const visao = this.temVisoes() && this.visao() !== 'dia' ? this.visao() : null;
    void this.router.navigate([], { relativeTo: this.rota, queryParams: { dia, visao }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  private visaoPedida(): Visao {
    const papel = this.auth.papel();
    if (papel !== 'medico' && papel !== 'recepcionista') return 'dia';
    const visao = this.rota.snapshot.queryParamMap.get('visao');
    return VISOES.find(opcao => opcao.valor === visao)?.valor ?? 'dia';
  }

  private diaPedido(): string | null {
    const dia = this.rota.snapshot.queryParamMap.get('dia');
    return ehDiaValido(dia) ? dia : null;
  }

  private substituir(agendamento: Appointment): void {
    this.agendamentos.update(lista => lista.map(atual => (atual.id === agendamento.id ? agendamento : atual)));
  }

  private marcarEmAndamento(id: number, emAndamento: boolean): void {
    this.emAndamento.update(atual => {
      const proximo = new Set(atual);
      if (emAndamento) proximo.add(id);
      else proximo.delete(id);
      return proximo;
    });
  }
}

function mensagemDaRecusa(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const detalhe: unknown = err.error?.detail;
    if (typeof detalhe === 'string') return detalhe;
    if (err.status === 0) return 'Sem conexão com o servidor. Tente novamente.';
  }
  return 'Não foi possível atualizar o agendamento. Tente novamente.';
}
