import { Component, ChangeDetectionStrategy, DestroyRef, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminService } from '../../services/admin.service';
import { LinkDeSenha } from '../../models/admin.model';
import { detalheDoErro } from '../../utils/arquivo-pdf';

type Estado = 'gerando' | 'pronto' | 'falha';
type Copia = 'nada' | 'copiado' | 'manual';

@Component({
  selector: 'app-link-de-senha-modal',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './link-de-senha-modal.component.html',
  styleUrls: ['./link-de-senha-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LinkDeSenhaModalComponent implements OnInit {
  @Input({ required: true }) contaId!: number;
  @Input({ required: true }) nome!: string;
  @Output() fechar = new EventEmitter<void>();

  @ViewChild('campoDoLink') campoDoLink?: ElementRef<HTMLInputElement>;

  readonly estado = signal<Estado>('gerando');
  readonly envio = signal<LinkDeSenha | null>(null);
  readonly errorMessage = signal<string>('');
  readonly copia = signal<Copia>('nada');

  private readonly adminService = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.adminService
      .gerarLinkDeSenha(this.contaId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: envio => {
          this.envio.set(envio);
          this.estado.set('pronto');
        },
        error: (err: unknown) => {
          this.errorMessage.set(mensagemDeErro(err));
          this.estado.set('falha');
        }
      });
  }

  async copiar(): Promise<void> {
    const link = this.envio()?.link;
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
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    const detalhe = detalheDoErro(err);
    if ((err.status === 400 || err.status === 409) && detalhe) return detalhe;
    if (err.status === 404) return 'Conta não encontrada.';
  }
  return 'Não foi possível gerar o link agora. Tente novamente.';
}
