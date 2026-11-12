import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, input, output, viewChild } from '@angular/core';

export interface LinhaDoResumo {
  rotulo: string;
  valor: string;
}

let proximoId = 0;

@Component({
  selector: 'app-confirmacao-modal',
  standalone: true,
  templateUrl: './confirmacao-modal.component.html',
  styleUrls: ['./confirmacao-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConfirmacaoModalComponent {
  readonly titulo = input.required<string>();
  readonly linhas = input.required<readonly LinhaDoResumo[]>();
  readonly rotuloConfirmar = input<string>('Confirmar');
  readonly rotuloCancelar = input<string>('Voltar');
  readonly rotuloOcupado = input<string>('Salvando...');
  readonly ocupado = input<boolean>(false);

  readonly confirmar = output<void>();
  readonly cancelar = output<void>();

  private readonly botaoCancelar = viewChild<ElementRef<HTMLButtonElement>>('botaoCancelar');

  readonly idDoTitulo = `confirmacao-titulo-${++proximoId}`;

  // O foco começa no Cancelar: um Enter distraído não grava nada.
  constructor() {
    afterNextRender(() => this.botaoCancelar()?.nativeElement.focus());
  }

  aoApertarEsc(): void {
    if (!this.ocupado()) this.cancelar.emit();
  }
}
