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
import { DatePipe, NgFor, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, interval } from 'rxjs';
import { AgendaMesComponent } from '../../components/agenda-mes/agenda-mes.component';
import { AgendaSemanaComponent, PessoaDaSemana } from '../../components/agenda-semana/agenda-semana.component';
import { AppointmentCardComponent } from '../../components/appointment-card/appointment-card.component';
import { BuscaDePacienteComponent, PacienteEscolhido } from '../../components/busca-de-paciente/busca-de-paciente.component';
import { FaixaDeDiasComponent } from '../../components/faixa-de-dias/faixa-de-dias.component';
import { AuthService } from '../../services/auth.service';
import { AppointmentService, FiltroDaAgenda, LIMITE_DA_LISTA_DO_PACIENTE } from '../../services/appointment.service';
import { DoctorService } from '../../services/doctor.service';
import { PatientService } from '../../services/patient.service';
import { MENSAGEM_SEM_PRONTUARIO, semProntuario } from '../../services/me.service';
import { Appointment, CONTAM_NA_AGENDA, ROTULO_STATUS_AGENDAMENTO, StatusPorAcao } from '../../models/appointment.model';
import { Medico, ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { Papel, STATUS_AGENDAMENTO, StatusAgendamento } from '../../models/enums';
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
import { ESTADO_DO_AGENDAR, estadoDaChegada } from '../../utils/volta-da-agenda';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'sem-medicos' | 'erro';
export type Visao = 'dia' | 'semana' | 'mes';

interface OpcaoDeVisao {
  valor: Visao;
  rotulo: string;
}

interface PacienteDoFiltro {
  id: number;
  nome: string | null;
}

interface DiaDoHistorico {
  dia: string;
  rotulo: string;
  agendamentos: Appointment[];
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
  imports: [DatePipe, NgFor, NgTemplateOutlet, RouterLink, AgendaMesComponent, BuscaDePacienteComponent, AgendaSemanaComponent, AppointmentCardComponent, FaixaDeDiasComponent],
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
  private readonly pacientesService = inject(PatientService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly tituloDoDia = viewChild<ElementRef<HTMLElement>>('tituloDoDia');
  private readonly busca = viewChild(BuscaDePacienteComponent);
  private readonly limparPacienteBotao = viewChild<ElementRef<HTMLButtonElement>>('limparPacienteBotao');
  private readonly avisoDeAgendado = viewChild<ElementRef<HTMLElement>>('avisoDeAgendado');
  private readonly tituloDaAgenda = viewChild<ElementRef<HTMLElement>>('tituloDaAgenda');
  private readonly chegada = estadoDaChegada();
  private carregamento: Subscription | null = null;
  private maisDoHistorico: Subscription | null = null;
  private periodoCarregado: string | null = null;
  private jaCarregadosDoPaciente = 0;

  readonly papel = this.auth.papel;
  readonly titulo = computed(() => {
    const papel = this.papel();
    return papel === null || papel === 'administrador' ? '' : TITULO_POR_PAPEL[papel];
  });
  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;
  readonly rotuloEspecialidade = ROTULO_ESPECIALIDADE;
  readonly visoes = VISOES;
  readonly temVisoes = computed(() => temVisoes(this.papel()));
  readonly temFiltroDePaciente = computed(() => this.papel() === 'medico' || this.papel() === 'recepcionista');
  readonly pessoaDaSemana = computed<PessoaDaSemana>(() => (this.papel() === 'paciente' ? 'medico' : 'paciente'));
  readonly situacoes = STATUS_AGENDAMENTO.map(valor => ({ valor, rotulo: ROTULO_STATUS_AGENDAMENTO[valor] }));

  agora = signal<Date>(new Date());
  diaSelecionado = signal<string>(this.diaPedido(this.rota.snapshot.queryParamMap) ?? dataLocal(new Date()));
  visao = signal<Visao>(this.visaoPedida(this.rota.snapshot.queryParamMap));
  medicoId = signal<number | null>(null);
  medicos = signal<Medico[]>([]);
  medicosProntos = signal<boolean>(false);
  medicosFalharam = signal<boolean>(false);
  estado = signal<Estado>('carregando');
  agendamentos = signal<Appointment[]>([]);
  emAndamento = signal<ReadonlySet<number>>(new Set());
  aviso = signal<string>('');
  situacao = signal<StatusAgendamento | null>(this.situacaoPedida(this.rota.snapshot.queryParamMap));
  paciente = signal<PacienteDoFiltro | null>(this.pacientePedido(this.rota.snapshot.queryParamMap));
  avisoDoAgendado = signal<boolean>(this.chegada.agendado !== null);
  temMais = signal<boolean>(false);
  carregandoMais = signal<boolean>(false);

  readonly listaDoPaciente = computed(() => this.paciente() !== null);
  readonly agendadoId = this.chegada.agendado;
  readonly novoAgendamento = computed(() => this.agendamentos().find(agendamento => agendamento.id === this.agendadoId) ?? null);
  // Hoje, a visão Dia e "sem filtro" são o padrão e ficam fora da URL; o paciente vai só pelo id, nunca pelo nome.
  private readonly parametrosDaUrl = computed(() => ({
    dia: this.diaSelecionado() === this.hoje() ? null : this.diaSelecionado(),
    visao: this.temVisoes() && this.visao() !== 'dia' ? this.visao() : null,
    paciente: this.paciente()?.id ?? null,
    status: this.situacao()
  }));
  readonly estadoParaAgendar = computed(() => {
    const parametros = Object.fromEntries(Object.entries(this.parametrosDaUrl()).filter(([, valor]) => valor !== null));
    const voltarPara = this.router.serializeUrl(this.router.createUrlTree(['/agenda'], { queryParams: parametros }));
    return { [ESTADO_DO_AGENDAR]: { agendado: null, voltarPara } };
  });
  readonly nomeDoPaciente = computed(
    () => this.paciente()?.nome ?? this.agendamentos().find(agendamento => agendamento.paciente_nome !== null)?.paciente_nome ?? 'Paciente escolhido'
  );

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
    if (this.listaDoPaciente()) return 'Lista do paciente: todo o histórico, do mais recente ao mais antigo';
    const visao = this.visao();
    if (visao === 'mes') return mesEAno(this.diaSelecionado());
    return visao === 'semana' ? intervaloDaSemana(this.diaSelecionado()) : this.rotuloDoDia();
  });
  readonly navegacao = computed(() => NAVEGACAO[this.visao()]);
  readonly mensagemSemMedicos = computed(() => `Nenhum médico cadastrado para mostrar ${this.visao() === 'mes' ? 'o mês' : 'a semana'}.`);
  // Semana e mês da recepção são de um médico só: somar agendas mostraria horários de pessoas diferentes como se fossem um.
  readonly exigeMedico = computed(() => this.papel() === 'recepcionista' && this.visao() !== 'dia' && !this.listaDoPaciente());

  readonly contagem = computed(() =>
    this.agendamentos()
      .filter(agendamento => CONTAM_NA_AGENDA.includes(agendamento.status))
      .reduce<Record<string, number>>((porDia, agendamento) => {
        const dia = diaLocalDe(agendamento.inicio);
        porDia[dia] = (porDia[dia] ?? 0) + 1;
        return porDia;
      }, {})
  );

  readonly historico = computed<DiaDoHistorico[]>(() => {
    const ordenados = [...this.agendamentos()].sort((a, b) => new Date(b.inicio).getTime() - new Date(a.inicio).getTime());
    const dias: DiaDoHistorico[] = [];
    for (const agendamento of ordenados) {
      const dia = diaLocalDe(agendamento.inicio);
      const ultimo = dias[dias.length - 1];
      if (ultimo !== undefined && ultimo.dia === dia) ultimo.agendamentos.push(agendamento);
      else dias.push({ dia, rotulo: `${diaDaSemanaCurto(dia)}, ${diaEMes(dia)}/${dia.slice(0, 4)}`, agendamentos: [agendamento] });
    }
    return dias;
  });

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
    const paciente = this.paciente();
    if (paciente !== null) this.carregarNomeDoPaciente(paciente.id);
    if (this.avisoDoAgendado()) afterNextRender(() => this.avisoDeAgendado()?.nativeElement.focus(), { injector: this.injector });
  }

  // A rota é a mesma (/agenda): o Angular reaproveita esta tela, então o Voltar aplica aqui o dia, a visão e os filtros de origem.
  voltar(): void {
    const destino = this.router.parseUrl(this.chegada.voltarPara ?? '/agenda').queryParamMap;
    this.avisoDoAgendado.set(false);
    this.diaSelecionado.set(this.diaPedido(destino) ?? this.hoje());
    this.visao.set(this.visaoPedida(destino));
    this.situacao.set(this.situacaoPedida(destino));
    this.paciente.set(this.pacientePedido(destino));
    this.gravarNaUrl();
    this.carregar();
    const paciente = this.paciente();
    if (paciente !== null) this.carregarNomeDoPaciente(paciente.id);
    afterNextRender(() => this.tituloDaAgenda()?.nativeElement.focus(), { injector: this.injector });
  }

  carregar(): void {
    if (!this.escolherMedicoDaVisao()) return;
    const periodo = this.chaveDoPeriodo();
    this.carregamento?.unsubscribe();
    this.maisDoHistorico?.unsubscribe();
    this.carregandoMais.set(false);
    this.temMais.set(false);
    this.estado.set('carregando');
    this.aviso.set('');
    this.carregamento = this.agenda.listar(this.filtro(0))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: agendamentos => {
          this.agendamentos.set(agendamentos);
          this.jaCarregadosDoPaciente = agendamentos.length;
          this.temMais.set(this.listaDoPaciente() && agendamentos.length === LIMITE_DA_LISTA_DO_PACIENTE);
          this.periodoCarregado = periodo;
          this.estado.set('pronto');
        },
        error: (err: unknown) => {
          this.periodoCarregado = null;
          this.estado.set(this.papel() === 'paciente' && semProntuario(err) ? 'sem-prontuario' : 'erro');
        }
      });
  }

  // A página seguinte pode repetir um agendamento se a lista mudou no servidor entre os pedidos: o cartão entra uma vez só.
  carregarMais(): void {
    if (!this.listaDoPaciente() || this.carregandoMais()) return;
    this.carregandoMais.set(true);
    this.aviso.set('');
    this.maisDoHistorico = this.agenda.listar(this.filtro(this.jaCarregadosDoPaciente))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: pagina => {
          const conhecidos = new Set(this.agendamentos().map(agendamento => agendamento.id));
          this.agendamentos.update(atuais => [...atuais, ...pagina.filter(agendamento => !conhecidos.has(agendamento.id))]);
          this.jaCarregadosDoPaciente += pagina.length;
          this.temMais.set(pagina.length === LIMITE_DA_LISTA_DO_PACIENTE);
          this.carregandoMais.set(false);
        },
        error: () => {
          this.carregandoMais.set(false);
          this.aviso.set('Não foi possível carregar mais agendamentos. Tente novamente.');
        }
      });
  }

  aoEscolherSituacao(evento: Event): void {
    const valor = (evento.target as HTMLSelectElement).value;
    this.situacao.set(ehSituacao(valor) ? valor : null);
    this.gravarNaUrl();
    this.carregar();
  }

  escolherPaciente(escolhido: PacienteEscolhido): void {
    this.paciente.set({ id: escolhido.id, nome: escolhido.nome });
    this.gravarNaUrl();
    this.carregar();
    afterNextRender(() => this.limparPacienteBotao()?.nativeElement.focus(), { injector: this.injector });
  }

  limparPaciente(): void {
    this.paciente.set(null);
    this.gravarNaUrl();
    this.carregar();
    afterNextRender(() => this.busca()?.focar(), { injector: this.injector });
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

  private filtro(offset: number): FiltroDaAgenda {
    const situacao = this.situacao();
    const situacoes = situacao === null ? [] : [situacao];
    const paciente = this.paciente();
    if (paciente !== null) return { tipo: 'paciente', pacienteId: paciente.id, offset, medicoId: this.medicoId(), situacoes };
    const [inicio, fim] = this.periodo();
    return { tipo: 'periodo', inicio, fim, medicoId: this.medicoId(), situacoes };
  }

  private carregarNomeDoPaciente(id: number): void {
    this.pacientesService.getPatient(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ficha => {
          if (this.paciente()?.id === id) this.paciente.set({ id, nome: ficha.name });
        },
        error: (err: unknown) => {
          if (!(err instanceof HttpErrorResponse && err.status === 404) || this.paciente()?.id !== id) return;
          this.paciente.set(null);
          this.gravarNaUrl();
          this.carregar();
          this.aviso.set('Paciente não encontrado. O filtro de paciente foi retirado.');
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
    const filtros = `${this.medicoId() ?? ''}|${this.situacao() ?? ''}`;
    const paciente = this.paciente();
    if (paciente !== null) return `paciente:${paciente.id}|${filtros}`;
    const [inicio, fim] = this.periodo();
    return `${inicio}|${fim}|${filtros}`;
  }

  private gravarNaUrl(): void {
    void this.router.navigate([], { relativeTo: this.rota, queryParams: this.parametrosDaUrl(), queryParamsHandling: 'merge', replaceUrl: true });
  }

  private situacaoPedida(parametros: ParamMap): StatusAgendamento | null {
    const valor = parametros.get('status');
    return ehSituacao(valor) ? valor : null;
  }

  private pacientePedido(parametros: ParamMap): PacienteDoFiltro | null {
    const papel = this.auth.papel();
    if (papel !== 'medico' && papel !== 'recepcionista') return null;
    const valor = parametros.get('paciente');
    if (valor === null || !/^[1-9]\d{0,9}$/.test(valor)) return null;
    return { id: Number(valor), nome: null };
  }

  private visaoPedida(parametros: ParamMap): Visao {
    if (!temVisoes(this.auth.papel())) return 'dia';
    const visao = parametros.get('visao');
    return VISOES.find(opcao => opcao.valor === visao)?.valor ?? 'dia';
  }

  private diaPedido(parametros: ParamMap): string | null {
    const dia = parametros.get('dia');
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

function temVisoes(papel: Papel | null): boolean {
  return papel === 'medico' || papel === 'recepcionista' || papel === 'paciente';
}

function ehSituacao(valor: string | null): valor is StatusAgendamento {
  return STATUS_AGENDAMENTO.some(situacao => situacao === valor);
}

function mensagemDaRecusa(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const detalhe: unknown = err.error?.detail;
    if (typeof detalhe === 'string') return detalhe;
    if (err.status === 0) return 'Sem conexão com o servidor. Tente novamente.';
  }
  return 'Não foi possível atualizar o agendamento. Tente novamente.';
}
