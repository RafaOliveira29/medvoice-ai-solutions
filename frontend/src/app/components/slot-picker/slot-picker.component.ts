import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import { DatePipe, NgFor } from '@angular/common';
import { HorarioLivre } from '../../models/doctor.model';

@Component({
  selector: 'app-slot-picker',
  standalone: true,
  imports: [DatePipe, NgFor],
  templateUrl: './slot-picker.component.html',
  styleUrls: ['./slot-picker.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SlotPickerComponent {
  readonly horarios = input.required<readonly HorarioLivre[]>();
  readonly selecionado = input<string | null>(null);
  readonly desabilitado = input(false);

  readonly escolher = output<string>();

  porInicio(_indice: number, horario: HorarioLivre): string {
    return horario.inicio;
  }
}
