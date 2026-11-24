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
import { formatDate } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { ConfirmacaoModalComponent, LinhaDoResumo } from '../../components/confirmacao-modal/confirmacao-modal.component';
import { FaixaDeDiasComponent } from '../../components/faixa-de-dias/faixa-de-dias.component';
import { SlotPickerComponent } from '../../components/slot-picker/slot-picker.component';
import { AppointmentService } from '../../services/appointment.service';
import { DoctorService } from '../../services/doctor.service';
import { Appointment, ROTULO_STATUS_AGENDAMENTO, podeReagendar } from '../../models/appointment.model';
import { HorarioLivre, ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { dataLocal, diaDaSemanaCurto, diaEMes, diaLocalDe, diasDaSemana, somarDias } from '../../utils/data-local';

type Estado = 'carregando' | 'pronto' | 'nao-encontrado' | 'erro';

export const MENSAGEM_TROCA_DE_PESSOA = 'Para trocar o médico ou o paciente, cancele e agende de novo.';

@Component({
  selector: 'app-reagendar',
  standalone: true,
  imports: [RouterLink, ConfirmacaoModalComponent, FaixaDeDiasComponent, SlotPickerComponent],
  templateUrl: './reagendar.component.html',
  styleUrls: ['./reagendar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReagendarComponent implements OnInit {
  private readonly agenda = inject(AppointmentService);
  private readonly medicosService = inject(DoctorService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly locale = inject(LOCALE_ID);
  private readonly avisoEl = viewChild<ElementRef<HTMLElement>>('avisoEl');
  private readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
  private carregamentoDosHorarios: Subscription | null = null;
  private origemDaConfirmacao: HTMLElement | null = null;

  readonly mensagemTrocaDePessoa = MENSAGEM_TROCA_DE_PESSOA;
  readonly hoje = dataLocal(new Date());

  estado = signal<Estado>('carregando');
  agendamento = signal<Appointment | null>(null);
  agora = signal<Date>(new Date());
  inicioDaSemana = signal<string>(diasDaSemana(this.hoje)[0]);
  dia = signal<string | null>(null);
  horarios = signal<HorarioLivre[]>([]);
  carregandoHorarios = signal<boolean>(false);
  falhaNosHorarios = signal<boolean>(false);
  horario = signal<string | null>(null);
  enviando = signal<boolean>(false);
  aviso = signal<string>('');
  confirmando = signal<boolean>(false);

  readonly reagendavel = computed(() => {
    const agendamento = this.agendamento();
    return agendamento !== null && podeReagendar(agendamento, this.agora());
  });
  readonly motivo = computed(() => {
    const agendamento = this.agendamento();
    if (agendamento === null) return '';
    if (['agendado', 'confirmado'].includes(agendamento.status)) {
      return 'Este agendamento já terminou e não pode mais ser reagendado.';
    }
    return `Só um agendamento agendado ou confirmado pode ser reagendado; este está como ${ROTULO_STATUS_AGENDAMENTO[agendamento.status].toLowerCase()}.`;
  });
  readonly diaAtual = computed(() => {
    const agendamento = this.agendamento();
    return agendamento === null ? null : diaLocalDe(agendamento.inicio);
  });
  readonly especialidade = computed(() => {
    const especialidade = this.agendamento()?.medico_especialidade ?? null;
    return especialidade === null ? null : ROTULO_ESPECIALIDADE[especialidade];
  });
  readonly medicoComEspecialidade = computed(() => {
    const agendamento = this.agendamento();
    if (agendamento === null) return '';
    const especialidade = this.especialidade();
    return especialidade === null ? agendamento.medico_nome : `${agendamento.medico_nome} · ${especialidade}`;
  });
  readonly de = computed(() => {
    const agendamento = this.agendamento();
    return agendamento === null ? '' : this.quando(agendamento.inicio);
  });
  readonly para = computed(() => {
    const horario = this.horario();
    return horario === null ? '' : this.quando(horario);
  });
  readonly semana = computed(() => diasDaSemana(this.inicioDaSemana()));
  readonly podeVoltarSemana = computed(() => this.inicioDaSemana() > diasDaSemana(this.hoje)[0]);
  readonly voltarParams = computed(() => {
    const dia = this.diaAtual();
    return dia === null ? {} : { dia };
  });
  readonly resumo = computed<LinhaDoResumo[]>(() => {
    const agendamento = this.agendamento();
    if (agendamento === null || this.horario() === null) return [];
    return [
      { rotulo: 'Paciente', valor: agendamento.paciente_nome ?? '—' },
      { rotulo: 'Médico', valor: this.medicoComEspecialidade() },
      { rotulo: 'De', valor: this.de() },
      { rotulo: 'Para', valor: this.para() }
    ];
  });
  readonly podeConfirmar = computed(() => this.reagendavel() && this.horario() !== null && !this.enviando());

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    if (!Number.isInteger(this.id) || this.id <= 0) {
      this.estado.set('nao-encontrado');
      return;
    }
    this.estado.set('carregando');
    this.agenda.buscar(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: agendamento => {
          this.agendamento.set(agendamento);
          this.agora.set(new Date());
          this.estado.set('pronto');
          if (this.reagendavel()) this.abrirNoDiaAtual(diaLocalDe(agendamento.inicio));
        },
        error: (err: unknown) => {
          this.estado.set(err instanceof HttpErrorResponse && err.status === 404 ? 'nao-encontrado' : 'erro');
        }
      });
  }

  escolherDia(dia: string): void {
    this.dia.set(dia);
    this.horario.set(null);
    this.carregarHorarios();
  }

  semanaAnterior(): void {
    if (this.podeVoltarSemana()) {
      this.inicioDaSemana.set(somarDias(this.inicioDaSemana(), -7));
    }
  }

  proximaSemana(): void {
    this.inicioDaSemana.set(somarDias(this.inicioDaSemana(), 7));
  }

  escolherHorario(inicio: string): void {
    this.horario.set(inicio);
    this.aviso.set('');
  }

  carregarHorarios(): void {
    const agendamento = this.agendamento();
    const dia = this.dia();
    if (agendamento === null || dia === null) return;
    this.carregamentoDosHorarios?.unsubscribe();
    this.carregandoHorarios.set(true);
    this.falhaNosHorarios.set(false);
    this.carregamentoDosHorarios = this.medicosService.horariosLivres(agendamento.medico_id, dia)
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

  // Só o "Reagendar" do modal grava; o início vai exatamente como veio da lista de horários livres.
  confirmar(): void {
    const inicio = this.horario();
    if (!this.confirmando() || !this.podeConfirmar() || inicio === null) return;
    this.enviando.set(true);
    this.aviso.set('');
    this.agenda.reagendar(this.id, inicio)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: agendamento => {
          void this.router.navigate(['/agenda'], { queryParams: { dia: diaLocalDe(agendamento.inicio), visao: 'dia' } });
        },
        error: (err: unknown) => {
          this.enviando.set(false);
          this.confirmando.set(false);
          afterNextRender(() => this.avisoEl()?.nativeElement.focus(), { injector: this.injector });
          // Quem perdeu a corrida pelo horário vê o motivo e a lista já sem ele, como no agendar.
          if (err instanceof HttpErrorResponse && err.status === 409) {
            this.aviso.set(detalheDe(err) ?? 'Esse horário não está mais disponível.');
            this.horario.set(null);
            this.carregarHorarios();
            return;
          }
          this.aviso.set(detalheDe(err) ?? 'Não foi possível reagendar. Tente novamente.');
        }
      });
  }

  rotuloDoDia(dia: string): string {
    return `${diaDaSemanaCurto(dia)}, ${diaEMes(dia)}`;
  }

  hora(instante: string): string {
    return formatDate(instante, 'HH:mm', this.locale);
  }

  private quando(instante: string): string {
    return `${this.rotuloDoDia(diaLocalDe(instante))} às ${this.hora(instante)}`;
  }

  // Um agendamento reagendável ainda não terminou, mas pode ter começado ontem e terminar hoje: a semana nunca abre antes de hoje.
  private abrirNoDiaAtual(diaDoAgendamento: string): void {
    const dia = diaDoAgendamento < this.hoje ? this.hoje : diaDoAgendamento;
    this.inicioDaSemana.set(diasDaSemana(dia)[0]);
    this.escolherDia(dia);
  }
}

function detalheDe(err: unknown): string | null {
  const detalhe: unknown = err instanceof HttpErrorResponse ? err.error?.detail : null;
  return typeof detalhe === 'string' ? detalhe : null;
}
