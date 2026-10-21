import { Component, ChangeDetectionStrategy, DestroyRef, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AccessLinkService } from '../../services/access-link.service';
import { LinkDeAcesso } from '../../models/access-link.model';

type Estado = 'gerando' | 'pronto' | 'falha';
type Copia = 'nada' | 'copiado' | 'manual';

@Component({
  selector: 'app-access-link-modal',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './access-link-modal.component.html',
  styleUrls: ['./access-link-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AccessLinkModalComponent implements OnInit {
  @Input({ required: true }) pacienteId!: number;
  @Input({ required: true }) nomeDoPaciente!: string;
  @Output() fechar = new EventEmitter<void>();

  @ViewChild('campoDoLink') campoDoLink?: ElementRef<HTMLInputElement>;

  estado = signal<Estado>('gerando');
  acesso = signal<LinkDeAcesso | null>(null);
  errorMessage = signal<string>('');
  copia = signal<Copia>('nada');

  private accessLink = inject(AccessLinkService);
  private destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.accessLink.gerar(this.pacienteId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (acesso) => {
          this.acesso.set(acesso);
          this.estado.set('pronto');
        },
        error: (err: unknown) => {
          this.errorMessage.set(mensagemDeErro(err));
          this.estado.set('falha');
        }
      });
  }

  async copiar(): Promise<void> {
    const link = this.acesso()?.link;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      this.copia.set('copiado');
    } catch {
      // Sem permissão ou fora de contexto seguro: o link fica selecionado para o Ctrl+C.
      this.campoDoLink?.nativeElement.select();
      this.copia.set('manual');
    }
  }
}

function mensagemDeErro(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) {
      return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    }
    const corpo: unknown = err.error;
    if ((err.status === 400 || err.status === 409) && typeof corpo === 'object' && corpo !== null && 'detail' in corpo && typeof corpo.detail === 'string') {
      return corpo.detail;
    }
    if (err.status === 404) {
      return 'Paciente não encontrado.';
    }
  }
  return 'Não foi possível gerar o acesso agora. Tente novamente.';
}
