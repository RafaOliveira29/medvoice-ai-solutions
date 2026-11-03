import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Consultation } from '../../models/consultation.model';

@Component({
  selector: 'app-laudo-externo',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './laudo-externo.component.html',
  styleUrls: ['./laudo-externo.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LaudoExternoComponent {
  readonly laudo = input.required<Consultation>();
}
