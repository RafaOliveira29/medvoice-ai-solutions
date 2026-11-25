import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  ElementRef,
  Injector,
  LOCALE_ID,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild
} from '@angular/core';
import { DatePipe, NgFor, formatDate } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { BuscaDePacienteComponent, PacienteEscolhido } from '../../components/busca-de-paciente/busca-de-paciente.component';
import { CalendarioDoMesComponent } from '../../components/calendario-do-mes/calendario-do-mes.component';
import { ConfirmacaoModalComponent, LinhaDoResumo } from '../../components/confirmacao-modal/confirmacao-modal.component';
import { FaixaDeDiasComponent } from '../../components/faixa-de-dias/faixa-de-dias.component';
import { SlotPickerComponent } from '../../components/slot-picker/slot-picker.component';
import { AuthService } from '../../services/auth.service';
import { AppointmentService } from '../../services/appointment.service';
import { DoctorService } from '../../services/doctor.service';
import { MENSAGEM_SEM_PRONTUARIO, semProntuario } from '../../services/me.service';
import { HorarioLivre, Medico } from '../../models/doctor.model';
import { dataLocal, diaDaSemanaCurto, diaEMes, diaLocalDe, diasDaSemana, mesEAno, somarDias, somarMeses } from '../../utils/data-local';
import { ESTADO_DO_AGENDAR, EstadoDoAgendar, estadoDaChegada } from '../../utils/volta-da-agenda';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'erro';
type VisaoDoDia = 'dia' | 'semana' | 'mes';

export interface EspecialidadeDoAgendar {
  codigo: string;
  nome: string;
}

export function especialidadesDosMedicos(medicos: readonly Medico[]): EspecialidadeDoAgendar[] {
  const porCodigo = new Map<string, string>();
  for (const medico of medicos) porCodigo.set(medico.specialty, medico.specialty_nome);
  return [...porCodigo].map(([codigo, nome]) => ({ codigo, nome })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

const VISOES_DO_DIA: readonly { valor: VisaoDoDia; rotulo: string }[] = [
  { valor: 'dia', rotulo: 'Dia' },
  { valor: 'semana', rotulo: 'Semana' },
  { valor: 'mes', rotulo: 'Mês' }
];

@Component({
  selector: 'app-agendar',
  standalone: true,
  imports: [DatePipe, NgFor, RouterLink, BuscaDePacienteComponent, CalendarioDoMesComponent, ConfirmacaoModalComponent, FaixaDeDiasComponent, SlotPickerComponent],
  templateUrl: './agendar.component.html',
  styleUrls: ['./agendar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgendarComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly agenda = inject(AppointmentService);
  private readonly medicosService = inject(DoctorService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly locale = inject(LOCALE_ID);
  private readonly avisoEl = viewChild<ElementRef<HTMLElement>>('avisoEl');
  private readonly busca = viewChild(BuscaDePacienteComponent);
  private readonly limparPacienteBotao = viewChild<ElementRef<HTMLButtonElement>>('limparPacienteBotao');
  private readonly voltarPara = estadoDaChegada().voltarPara;
  private carregamentoDosHorarios: Subscription | null = null;
  private origemDaConfirmacao: HTMLElement | null = null;

  readonly ehRecepcao = computed(() => this.auth.papel() === 'recepcionista');
  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;
  readonly hoje = dataLocal(new Date());
  readonly visoes = VISOES_DO_DIA;
  readonly mesEAno = mesEAno;

  estado = signal<Estado>('carregando');
  medicos = signal<Medico[]>([]);
  paciente = signal<PacienteEscolhido | null>(null);
  especialidade = signal<string | null>(null);
  medicoId = signal<number | null>(null);
  visao = signal<VisaoDoDia>('semana');
  referencia = signal<string>(this.hoje);
  dia = signal<string | null>(null);
  horarios = signal<HorarioLivre[]>([]);
  carregandoHorarios = signal<boolean>(false);
  falhaNosHorarios = signal<boolean>(false);
  horario = signal<string | null>(null);
  enviando = signal<boolean>(false);
  aviso = signal<string>('');
  confirmando = signal<boolean>(false);

  readonly especialidades = computed(() => especialidadesDosMedicos(this.medicos()));
  readonly medicosDaEspecialidade = computed(() => this.medicos().filter(medico => medico.specialty === this.especialidade()));
  readonly medico = computed(() => this.medicos().find(medico => medico.id === this.medicoId()) ?? null);
  readonly semana = computed(() => diasDaSemana(this.referencia()));
  readonly podeVoltarSemana = computed(() => this.semana()[0] > diasDaSemana(this.hoje)[0]);
  readonly podeVoltarMes = computed(() => this.referencia().slice(0, 7) > this.hoje.slice(0, 7));
  readonly podeVoltarDia = computed(() => (this.dia() ?? this.hoje) > this.hoje);
  readonly resumo = computed<LinhaDoResumo[]>(() => {
    const medico = this.medico();
    const dia = this.dia();
    const horario = this.horario();
    if (medico === null || dia === null || horario === null) return [];
    const paciente = this.paciente();
    return [
      ...(this.ehRecepcao() && paciente !== null ? [{ rotulo: 'Paciente', valor: paciente.nome }] : []),
      { rotulo: 'Especialidade', valor: medico.specialty_nome },
      { rotulo: 'Médico', valor: medico.name },
      { rotulo: 'Dia', valor: this.rotuloDoDia(dia) },
      { rotulo: 'Horário', valor: formatDate(horario, 'HH:mm', this.locale) }
    ];
  });
  readonly podeConfirmar = computed(
    () => this.horario() !== null && this.medicoId() !== null && (!this.ehRecepcao() || this.paciente() !== null) && !this.enviando()
  );

  ngOnInit(): void {
    if (this.auth.papel() === 'paciente' && this.auth.usuario()?.patient_id === null) {
      this.estado.set('sem-prontuario');
      return;
    }
    this.carregar();
  }

  carregar(): void {
    this.estado.set('carregando');
    this.medicosService.listar()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: medicos => {
          this.medicos.set(medicos);
          this.estado.set('pronto');
        },
        error: () => this.estado.set('erro')
      });
  }

  escolherPaciente(escolhido: PacienteEscolhido): void {
    this.paciente.set(escolhido);
    afterNextRender(() => this.limparPacienteBotao()?.nativeElement.focus(), { injector: this.injector });
  }

  limparPaciente(): void {
    this.paciente.set(null);
    afterNextRender(() => this.busca()?.focar(), { injector: this.injector });
  }

  escolherEspecialidade(especialidade: string): void {
    this.especialidade.set(especialidade);
    this.medicoId.set(null);
    this.limparHorarios();
  }

  escolherMedico(id: number): void {
    this.medicoId.set(id);
    this.escolherDia(this.hoje);
  }

  // Os botões de dia passado já vêm desabilitados; a defesa aqui cobre quem chamar por outro caminho.
  escolherDia(dia: string): void {
    if (dia < this.hoje) return;
    this.dia.set(dia);
    this.referencia.set(dia);
    this.horario.set(null);
    this.carregarHorarios();
  }

  escolherVisao(visao: VisaoDoDia): void {
    this.visao.set(visao);
    this.referencia.set(this.dia() ?? this.hoje);
  }

  diaAnterior(): void {
    this.escolherDia(somarDias(this.dia() ?? this.hoje, -1));
  }

  proximoDia(): void {
    this.escolherDia(somarDias(this.dia() ?? this.hoje, 1));
  }

  semanaAnterior(): void {
    if (this.podeVoltarSemana()) this.referencia.set(somarDias(this.referencia(), -7));
  }

  proximaSemana(): void {
    this.referencia.set(somarDias(this.referencia(), 7));
  }

  mesAnterior(): void {
    if (this.podeVoltarMes()) this.referencia.set(somarMeses(this.referencia(), -1));
  }

  proximoMes(): void {
    this.referencia.set(somarMeses(this.referencia(), 1));
  }

  escolherHorario(inicio: string): void {
    this.horario.set(inicio);
    this.aviso.set('');
  }

  carregarHorarios(): void {
    const medicoId = this.medicoId();
    const dia = this.dia();
    if (medicoId === null || dia === null) return;
    this.carregamentoDosHorarios?.unsubscribe();
    this.carregandoHorarios.set(true);
    this.falhaNosHorarios.set(false);
    this.carregamentoDosHorarios = this.medicosService.horariosLivres(medicoId, dia)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: horarios => {
          this.horarios.set(horarios);
          this.carregandoHorarios.set(false);
        },
        error: () => {
          this.horarios.set([]);
          this.falhaNosHorarios.set(true);
          this.carregandoHorarios.set(false);
        }
      });
  }

  pedirConfirmacao(evento: Event): void {
    if (!this.podeConfirmar()) return;
    this.origemDaConfirmacao = evento.currentTarget instanceof HTMLElement ? evento.currentTarget : null;
    this.aviso.set('');
    this.confirmando.set(true);
  }

  cancelarConfirmacao(): void {
    if (this.enviando()) return;
    this.confirmando.set(false);
    const origem = this.origemDaConfirmacao;
    if (origem?.isConnected) afterNextRender(() => origem.focus(), { injector: this.injector });
  }

  // Só o "Agendar" do modal grava: abrir o modal e voltar dele não chamam o servidor.
  confirmar(): void {
    const medicoId = this.medicoId();
    const inicio = this.horario();
    if (!this.confirmando() || !this.podeConfirmar() || medicoId === null || inicio === null) return;
    this.enviando.set(true);
    this.aviso.set('');
    this.agenda.agendar(medicoId, inicio, this.paciente()?.id ?? null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: agendamento => {
          const estado: EstadoDoAgendar = { agendado: agendamento.id, voltarPara: this.voltarPara };
          void this.router.navigate(['/agenda'], { queryParams: { dia: diaLocalDe(agendamento.inicio) }, state: { [ESTADO_DO_AGENDAR]: estado } });
        },
        error: (err: unknown) => {
          this.enviando.set(false);
          this.confirmando.set(false);
          afterNextRender(() => this.avisoEl()?.nativeElement.focus(), { injector: this.injector });
          if (this.auth.papel() === 'paciente' && semProntuario(err)) {
            this.estado.set('sem-prontuario');
            return;
          }
          // Quem perdeu a corrida pelo horário vê o motivo e a lista já sem ele, sem precisar recarregar a página.
          if (err instanceof HttpErrorResponse && err.status === 409) {
            this.aviso.set(detalheDe(err) ?? 'Esse horário não está mais disponível.');
            this.horario.set(null);
            this.carregarHorarios();
            return;
          }
          this.aviso.set(detalheDe(err) ?? 'Não foi possível agendar. Tente novamente.');
        }
      });
  }

  rotuloDoDia(dia: string): string {
    return `${diaDaSemanaCurto(dia)}, ${diaEMes(dia)}`;
  }

  private limparHorarios(): void {
    this.carregamentoDosHorarios?.unsubscribe();
    this.dia.set(null);
    this.horario.set(null);
    this.horarios.set([]);
    this.carregandoHorarios.set(false);
    this.falhaNosHorarios.set(false);
  }
}

function detalheDe(err: unknown): string | null {
  const detalhe: unknown = err instanceof HttpErrorResponse ? err.error?.detail : null;
  return typeof detalhe === 'string' ? detalhe : null;
}
