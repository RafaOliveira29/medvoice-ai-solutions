import { Component, ChangeDetectionStrategy, DestroyRef, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Consultation } from '../../models/consultation.model';
import { AbrirPdfService } from '../../services/abrir-pdf.service';
import { ConsultationService } from '../../services/consultation.service';

export const MENSAGEM_PDF_SEM_TEXTO = 'Este PDF não tem texto pesquisável; baixe o arquivo para ler.';

@Component({
  selector: 'app-laudo-externo',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './laudo-externo.component.html',
  styleUrls: ['./laudo-externo.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LaudoExternoComponent {
  private readonly consultas = inject(ConsultationService);
  private readonly pdf = inject(AbrirPdfService);
  private readonly destroyRef = inject(DestroyRef);

  readonly laudo = input.required<Consultation>();
  readonly mensagemSemTexto = MENSAGEM_PDF_SEM_TEXTO;
  readonly baixando = signal(false);
  readonly erroDoDownload = signal<string | null>(null);

  baixarPdf(): void {
    const id = this.laudo().id;
    if (id == null || this.baixando()) return;
    this.baixando.set(true);
    this.erroDoDownload.set(null);
    this.pdf.baixar(this.consultas.arquivoDoLaudo(id), `laudo-importado-${id}.pdf`)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.baixando.set(false),
        error: (err: unknown) => {
          this.baixando.set(false);
          this.erroDoDownload.set(mensagemDoDownload(err));
        }
      });
  }
}

function mensagemDoDownload(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    if (err.status === 404) return 'O PDF deste laudo não foi encontrado.';
  }
  return 'Não foi possível baixar o PDF agora. Tente novamente.';
}
