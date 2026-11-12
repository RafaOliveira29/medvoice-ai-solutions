import { Component, ChangeDetectionStrategy, computed, input, output, signal } from '@angular/core';
import { DatePipe, NgClass } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Appointment, ROTULO_ORIGEM_AGENDAMENTO, ROTULO_STATUS_AGENDAMENTO, podeReagendar } from '../../models/appointment.model';
import { ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { Papel } from '../../models/enums';
import { ORIGEM_AGENDA } from '../../utils/atendimento';
import { dataLocal, mesmoDiaLocal } from '../../utils/data-local';

@Component({
  selector: 'app-appointment-card',
  standalone: true,
  imports: [DatePipe, NgClass, RouterLink],
  templateUrl: './appointment-card.component.html',
  styleUrls: ['./appointment-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppointmentCardComponent {
  readonly agendamento = input.required<Appointment>();
  readonly papel = input.required<Papel>();
  readonly agora = input.required<Date>();
  readonly ocupado = input(false);

  readonly confirmar = output<void>();
  readonly cancelar = output<void>();
  readonly marcarFalta = output<void>();

  readonly perguntandoCancelamento = signal(false);
  readonly origemAgenda = ORIGEM_AGENDA;

  readonly rotuloStatus = computed(() => ROTULO_STATUS_AGENDAMENTO[this.agendamento().status]);
  readonly rotuloOrigem = computed(() => ROTULO_ORIGEM_AGENDAMENTO[this.agendamento().origem]);
  readonly especialidade = computed(() => {
    const especialidade = this.agendamento().medico_especialidade;
    return especialidade === null ? null : ROTULO_ESPECIALIDADE[especialidade];
  });
  readonly encerrado = computed(() => ['cancelado', 'faltou'].includes(this.agendamento().status));

  private readonly ativo = computed(() => ['agendado', 'confirmado'].includes(this.agendamento().status));

  // O vínculo com a gravação marca o agendamento como realizado e não volta: só no dia dele.
  readonly podeAtender = computed(
    () => this.papel() === 'medico' && this.ativo() && mesmoDiaLocal(this.agendamento().inicio, dataLocal(this.agora()))
  );

  // Consulta apagada deixa o agendamento realizado sem consulta: o link levaria a um 404.
  readonly podeVerLaudo = computed(
    () => this.papel() === 'medico' && this.agendamento().status === 'realizado' && this.agendamento().consultation_id !== null
  );

  readonly podeConfirmar = computed(() => this.papel() === 'recepcionista' && this.agendamento().status === 'agendado');
  readonly mostraFalta = computed(() => this.papel() === 'recepcionista' && this.agendamento().status === 'agendado');
  readonly faltaLiberada = computed(() => this.agora().getTime() > new Date(this.agendamento().fim).getTime());

  readonly podeCancelar = computed(() => {
    const agendamento = this.agendamento();
    if (this.papel() === 'recepcionista') return this.ativo();
    return this.papel() === 'paciente' && agendamento.status === 'agendado' && this.agora().getTime() < new Date(agendamento.inicio).getTime();
  });

  readonly podeReagendar = computed(() => this.papel() === 'recepcionista' && podeReagendar(this.agendamento(), this.agora()));

  readonly temAcoes = computed(
    () =>
      this.podeAtender() || this.podeVerLaudo() || this.podeConfirmar() || this.mostraFalta() || this.podeReagendar() || this.podeCancelar()
  );

  confirmarCancelamento(): void {
    this.perguntandoCancelamento.set(false);
    this.cancelar.emit();
  }
}
