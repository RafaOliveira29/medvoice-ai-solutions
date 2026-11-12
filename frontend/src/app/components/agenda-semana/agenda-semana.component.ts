import { Component, ChangeDetectionStrategy, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import {
  Appointment,
  CONTAM_NA_AGENDA,
  ICONE_STATUS_AGENDAMENTO,
  ROTULO_STATUS_AGENDAMENTO,
  quantosAgendamentos
} from '../../models/appointment.model';
import { diaDaSemanaCurto, diaEMes, diaLocalDe } from '../../utils/data-local';

interface DiaDaSemana {
  dia: string;
  titulo: string;
  quantidade: string;
  agendamentos: Appointment[];
}

@Component({
  selector: 'app-agenda-semana',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './agenda-semana.component.html',
  styleUrls: ['./agenda-semana.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgendaSemanaComponent {
  readonly dias = input.required<readonly string[]>();
  readonly agendamentos = input.required<readonly Appointment[]>();
  readonly hoje = input.required<string>();
  readonly selecionado = input<string | null>(null);

  readonly escolher = output<string>();

  readonly rotuloStatus = ROTULO_STATUS_AGENDAMENTO;
  readonly iconeStatus = ICONE_STATUS_AGENDAMENTO;

  readonly colunas = computed<DiaDaSemana[]>(() => {
    const ordenados = [...this.agendamentos()].sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime());
    return this.dias().map(dia => {
      const agendamentos = ordenados.filter(agendamento => diaLocalDe(agendamento.inicio) === dia);
      return {
        dia,
        titulo: `${diaDaSemanaCurto(dia)}, ${diaEMes(dia)}`,
        quantidade: quantosAgendamentos(agendamentos.filter(agendamento => CONTAM_NA_AGENDA.includes(agendamento.status)).length),
        agendamentos
      };
    });
  });
}
