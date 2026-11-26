import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminService } from '../../services/admin.service';
import { AdminUser } from '../../models/admin.model';
import { detalheDoErro } from '../../utils/arquivo-pdf';

type Passo = 'aviso' | 'confirmacao';

@Component({
  selector: 'app-excluir-conta-modal',
  standalone: true,
  templateUrl: './excluir-conta-modal.component.html',
  styleUrls: ['./excluir-conta-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ExcluirContaModalComponent {
  readonly conta = input.required<AdminUser>();
  readonly fechar = output<void>();
  readonly excluida = output<AdminUser>();
  readonly inativar = output<AdminUser>();

  private readonly adminService = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campoDoEmail');
  private readonly cancelar = viewChild<ElementRef<HTMLButtonElement>>('botaoCancelar');
  private readonly inativarDepoisDaRecusa = viewChild<ElementRef<HTMLButtonElement>>('botaoInativar');

  readonly passo = signal<Passo>('aviso');
  readonly digitado = signal<string>('');
  readonly excluindo = signal<boolean>(false);
  readonly erro = signal<string>('');
  readonly temRegistros = signal<boolean>(false);

  // a mesma conferência do back: sem diferenciar maiúsculas e sem os espaços das pontas
  readonly confere = computed(() => this.digitado().trim().toLowerCase() === this.conta().email.toLowerCase());

  // o 409 não diz qual registro segura a conta: a grade de horários conta como registro, e salvá-la vazia a libera
  readonly dicaDaGrade = computed(() => this.temRegistros() && this.conta().role === 'medico' && !this.conta().sem_horario);

  constructor() {
    afterNextRender(() => this.cancelar()?.nativeElement.focus());
  }

  continuar(): void {
    this.passo.set('confirmacao');
    this.erro.set('');
    afterNextRender(() => this.campo()?.nativeElement.focus(), { injector: this.injector });
  }

  aoDigitar(texto: string): void {
    this.digitado.set(texto);
    if (!this.temRegistros()) this.erro.set('');
  }

  excluir(): void {
    if (!this.confere() || this.excluindo() || this.temRegistros()) return;
    this.excluindo.set(true);
    this.erro.set('');
    this.adminService
      .excluir(this.conta().id, this.digitado())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.excluida.emit(this.conta()),
        error: (err: unknown) => {
          this.excluindo.set(false);
          this.erro.set(mensagemDeErro(err));
          if (err instanceof HttpErrorResponse && err.status === 409) {
            this.temRegistros.set(true);
            // o campo e o Excluir saem de cena: o foco vai para o próximo passo possível, sem cair no fim da página
            afterNextRender(() => (this.inativarDepoisDaRecusa() ?? this.cancelar())?.nativeElement.focus(), { injector: this.injector });
          } else {
            afterNextRender(() => this.campo()?.nativeElement.focus(), { injector: this.injector });
          }
        }
      });
  }
}

function mensagemDeErro(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    const detalhe = detalheDoErro(err);
    if ((err.status === 400 || err.status === 409) && detalhe) return detalhe;
    if (err.status === 404) return 'Esta conta não existe mais.';
  }
  return 'Não foi possível excluir a conta agora. Tente novamente.';
}
