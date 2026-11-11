import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type VarianteMarca = 'escura' | 'clara';

@Component({
  selector: 'app-marca',
  standalone: true,
  templateUrl: './marca.component.html',
  styleUrls: ['./marca.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.marca--clara]': "variante() === 'clara'" }
})
export class MarcaComponent {
  readonly variante = input<VarianteMarca>('escura');
}
