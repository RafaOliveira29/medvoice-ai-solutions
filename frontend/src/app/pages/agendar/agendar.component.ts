import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, NgFor } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, forkJoin, of } from 'rxjs';
import { FaixaDeDiasComponent } from '../../components/faixa-de-dias/faixa-de-dias.component';
import { SlotPickerComponent } from '../../components/slot-picker/slot-picker.component';
import { AuthService } from '../../services/auth.service';
import { AppointmentService } from '../../services/appointment.service';
import { DoctorService } from '../../services/doctor.service';
import { PatientService } from '../../services/patient.service';
import { MENSAGEM_SEM_PRONTUARIO, semProntuario } from '../../services/me.service';
import { Appointment } from '../../models/appointment.model';
import { HorarioLivre, Medico, ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { Especialidade } from '../../models/enums';
import { Patient } from '../../models/patient.model';
import { dataLocal, diaDaSemanaCurto, diaEMes, diaLocalDe, diasDaSemana, somarDias } from '../../utils/data-local';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'erro';

@Component({
  selector: 'app-agendar',
  standalone: true,
  imports: [DatePipe, NgFor, RouterLink, FaixaDeDiasComponent, SlotPickerComponent],
  templateUrl: './agendar.component.html',
  styleUrls: ['./agendar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgendarComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly agenda = inject(AppointmentService);
  private readonly medicosService = inject(DoctorService);
  private readonly pacientesService = inject(PatientService);
  private readonly destroyRef = inject(DestroyRef);
  private carregamentoDosHorarios: Subscription | null = null;

  readonly ehRecepcao = computed(() => this.auth.papel() === 'recepcionista');
  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;
  readonly rotuloEspecialidade = ROTULO_ESPECIALIDADE;
  readonly hoje = dataLocal(new Date());

  estado = signal<Estado>('carregando');
  medicos = signal<Medico[]>([]);
  pacientes = signal<Patient[]>([]);
  pacienteId = signal<number | null>(null);
  especialidade = signal<Especialidade | null>(null);
  medicoId = signal<number | null>(null);
  inicioDaSemana = signal<string>(diasDaSemana(this.hoje)[0]);
  dia = signal<string | null>(null);
  horarios = signal<HorarioLivre[]>([]);
  carregandoHorarios = signal<boolean>(false);
  falhaNosHorarios = signal<boolean>(false);
  horario = signal<string | null>(null);
  enviando = signal<boolean>(false);
  aviso = signal<string>('');
  agendado = signal<Appointment | null>(null);

  readonly especialidades = computed(() =>
    [...new Set(this.medicos().map(medico => medico.specialty))].sort((a, b) =>
      ROTULO_ESPECIALIDADE[a].localeCompare(ROTULO_ESPECIALIDADE[b], 'pt-BR')
    )
  );
  readonly medicosDaEspecialidade = computed(() => this.medicos().filter(medico => medico.specialty === this.especialidade()));
  readonly medico = computed(() => this.medicos().find(medico => medico.id === this.medicoId()) ?? null);
  readonly paciente = computed(() => this.pacientes().find(paciente => paciente.id === this.pacienteId()) ?? null);
  readonly semana = computed(() => diasDaSemana(this.inicioDaSemana()));
  readonly podeVoltarSemana = computed(() => this.inicioDaSemana() > diasDaSemana(this.hoje)[0]);
  readonly podeConfirmar = computed(
    () => this.horario() !== null && this.medicoId() !== null && (!this.ehRecepcao() || this.pacienteId() !== null) && !this.enviando()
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
    forkJoin({
      medicos: this.medicosService.listar(),
      pacientes: this.ehRecepcao() ? this.pacientesService.getPatients() : of<Patient[]>([])
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ medicos, pacientes }) => {
          this.medicos.set(medicos);
          this.pacientes.set([...pacientes].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
          this.estado.set('pronto');
        },
        error: () => this.estado.set('erro')
      });
  }

  aoEscolherPaciente(evento: Event): void {
    const valor = (evento.target as HTMLSelectElement).value;
    this.pacienteId.set(valor === '' ? null : Number(valor));
    this.agendado.set(null);
  }

  escolherEspecialidade(especialidade: Especialidade): void {
    this.especialidade.set(especialidade);
    this.medicoId.set(null);
    this.limparHorarios();
  }

  escolherMedico(id: number): void {
    this.medicoId.set(id);
    this.inicioDaSemana.set(diasDaSemana(this.hoje)[0]);
    this.escolherDia(this.hoje);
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
    this.agendado.set(null);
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

  confirmar(): void {
    const medicoId = this.medicoId();
    const inicio = this.horario();
    if (!this.podeConfirmar() || medicoId === null || inicio === null) return;
    this.enviando.set(true);
    this.aviso.set('');
    this.agenda.agendar(medicoId, inicio, this.pacienteId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: agendamento => {
          this.enviando.set(false);
          this.agendado.set(agendamento);
          this.horario.set(null);
          this.carregarHorarios();
        },
        error: (err: unknown) => {
          this.enviando.set(false);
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

  diaDoAgendamento(agendamento: Appointment): string {
    return diaLocalDe(agendamento.inicio);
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
