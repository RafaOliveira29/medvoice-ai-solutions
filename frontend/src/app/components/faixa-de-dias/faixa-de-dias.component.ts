import { Component, ChangeDetectionStrategy, computed, input, output } from '@angular/core';
import { NgFor } from '@angular/common';
import { diaDaSemanaCurto, diaEMes } from '../../utils/data-local';

interface DiaDaFaixa {
  dia: string;
  semana: string;
  numero: string;
  quantidade: number;
  passado: boolean;
  rotulo: string;
}

@Component({
  selector: 'app-faixa-de-dias',
  standalone: true,
  imports: [NgFor],
  templateUrl: './faixa-de-dias.component.html',
  styleUrls: ['./faixa-de-dias.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FaixaDeDiasComponent {
  readonly dias = input.required<readonly string[]>();
  readonly selecionado = input.required<string>();
  readonly hoje = input.required<string>();
  readonly contagem = input<Readonly<Record<string, number>>>({});
  readonly minimo = input<string | null>(null);

  readonly escolher = output<string>();

  readonly itens = computed<DiaDaFaixa[]>(() => {
    const minimo = this.minimo();
    return this.dias().map(dia => {
      const quantidade = this.contagem()[dia] ?? 0;
      const semana = diaDaSemanaCurto(dia);
      const passado = minimo !== null && dia < minimo;
      return {
        dia,
        semana,
        numero: dia.slice(8),
        quantidade,
        passado,
        rotulo: `${semana}, ${diaEMes(dia)}: ${quantidade === 1 ? '1 agendamento' : `${quantidade} agendamentos`}${passado ? ': já passou' : ''}`
      };
    });
  });
}
