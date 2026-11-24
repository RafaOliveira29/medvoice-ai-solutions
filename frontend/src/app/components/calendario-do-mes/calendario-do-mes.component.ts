import { Component, ChangeDetectionStrategy, computed, input, output } from '@angular/core';
import { diaDaSemanaCurto, diaEMes, gradeDoMes, mesEAno } from '../../utils/data-local';

interface CasaDoMes {
  dia: string;
  numero: string;
  doMes: boolean;
  passado: boolean;
  rotulo: string;
}

@Component({
  selector: 'app-calendario-do-mes',
  standalone: true,
  templateUrl: './calendario-do-mes.component.html',
  styleUrls: ['./calendario-do-mes.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CalendarioDoMesComponent {
  readonly mes = input.required<string>();
  readonly selecionado = input.required<string>();
  readonly hoje = input.required<string>();
  readonly minimo = input<string | null>(null);

  readonly escolher = output<string>();

  readonly semana = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'] as const;
  readonly titulo = computed(() => `Dias de ${mesEAno(this.mes())}`);

  readonly casas = computed<CasaDoMes[]>(() => {
    const mes = this.mes().slice(0, 7);
    const minimo = this.minimo();
    return gradeDoMes(this.mes()).map(dia => {
      const passado = minimo !== null && dia < minimo;
      return {
        dia,
        numero: String(Number(dia.slice(8))),
        doMes: dia.slice(0, 7) === mes,
        passado,
        rotulo: `${diaDaSemanaCurto(dia)}, ${diaEMes(dia)}${passado ? ': já passou' : ''}`
      };
    });
  });
}
