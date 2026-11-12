import { Component, ChangeDetectionStrategy, computed, input, output } from '@angular/core';
import {
  Appointment,
  CONTAM_NA_AGENDA,
  ICONE_STATUS_AGENDAMENTO,
  ROTULO_STATUS_AGENDAMENTO,
  quantosAgendamentos
} from '../../models/appointment.model';
import { StatusAgendamento } from '../../models/enums';
import { diaDaSemanaCurto, diaEMes, diaLocalDe, gradeDoMes, nomeDoMes } from '../../utils/data-local';

interface ContagemDeStatus {
  status: StatusAgendamento;
  quantidade: number;
  rotulo: string;
}

interface DiaDoMes {
  dia: string;
  numero: string;
  doMes: boolean;
  titulo: string;
  total: number;
  contagens: ContagemDeStatus[];
  rotulo: string;
}

interface ItemDaLegenda {
  status: StatusAgendamento;
  rotulo: string;
}

@Component({
  selector: 'app-agenda-mes',
  standalone: true,
  templateUrl: './agenda-mes.component.html',
  styleUrls: ['./agenda-mes.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgendaMesComponent {
  readonly dia = input.required<string>();
  readonly agendamentos = input.required<readonly Appointment[]>();
  readonly hoje = input.required<string>();
  readonly selecionado = input<string | null>(null);

  readonly escolher = output<string>();

  readonly iconeStatus = ICONE_STATUS_AGENDAMENTO;
  readonly diasDaSemana = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'] as const;
  readonly legenda: readonly ItemDaLegenda[] = CONTAM_NA_AGENDA.map(status => ({ status, rotulo: ROTULO_STATUS_AGENDAMENTO[status] }));
  readonly nomeDoMes = computed(() => nomeDoMes(this.dia()));

  private readonly porDia = computed(() => {
    const porDia: Record<string, Partial<Record<StatusAgendamento, number>>> = {};
    for (const agendamento of this.agendamentos()) {
      if (!CONTAM_NA_AGENDA.includes(agendamento.status)) continue;
      const dia = diaLocalDe(agendamento.inicio);
      const contagem = (porDia[dia] ??= {});
      contagem[agendamento.status] = (contagem[agendamento.status] ?? 0) + 1;
    }
    return porDia;
  });

  readonly grade = computed<DiaDoMes[]>(() => {
    const mes = this.dia().slice(0, 7);
    return gradeDoMes(this.dia()).map(dia => {
      const contagem = this.porDia()[dia] ?? {};
      const contagens = CONTAM_NA_AGENDA.filter(status => (contagem[status] ?? 0) > 0).map(status => {
        const quantidade = contagem[status] ?? 0;
        return { status, quantidade, rotulo: rotuloDoStatus(status, quantidade) };
      });
      const total = contagens.reduce((soma, item) => soma + item.quantidade, 0);
      const titulo = `${diaDaSemanaCurto(dia)}, ${diaEMes(dia)}`;
      const detalhe = contagens.length === 0 ? '' : ` (${contagens.map(item => `${item.quantidade} ${item.rotulo}`).join(', ')})`;
      return {
        dia,
        numero: String(Number(dia.slice(8))),
        doMes: dia.startsWith(mes),
        titulo,
        total,
        contagens,
        rotulo: `${titulo}: ${quantosAgendamentos(total)}${detalhe}. Ver os agendamentos do dia`
      };
    });
  });

  readonly comAgendamento = computed(() => this.grade().filter(dia => dia.doMes && dia.total > 0));
}

function rotuloDoStatus(status: StatusAgendamento, quantidade: number): string {
  const rotulo = ROTULO_STATUS_AGENDAMENTO[status].toLowerCase();
  return quantidade === 1 ? rotulo : `${rotulo}s`;
}
