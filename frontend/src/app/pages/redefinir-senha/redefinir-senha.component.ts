import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RedefinicaoDeSenhaService } from '../../services/redefinicao-de-senha.service';
import { MarcaComponent } from '../../components/marca/marca.component';
import { LIMITE_DE_BYTES_DA_SENHA, TAMANHO_MINIMO_DA_SENHA, cabeNoLimiteDeBytes, senhasIguais } from '../../utils/senha';

type Estado = 'pronto' | 'concluido' | 'invalido';

@Component({
  selector: 'app-redefinir-senha',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, MarcaComponent],
  templateUrl: './redefinir-senha.component.html',
  styleUrls: ['./redefinir-senha.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RedefinirSenhaComponent {
  readonly tamanhoMinimoDaSenha = TAMANHO_MINIMO_DA_SENHA;
  readonly limiteDeBytesDaSenha = LIMITE_DE_BYTES_DA_SENHA;

  private readonly route = inject(ActivatedRoute);
  private readonly redefinicao = inject(RedefinicaoDeSenhaService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  // o token fica só aqui, fora de signal, título, log e mensagem de erro
  private readonly token = this.route.snapshot.paramMap.get('token') ?? '';

  readonly estado = signal<Estado>(this.token ? 'pronto' : 'invalido');
  readonly enviando = signal<boolean>(false);
  readonly erro = signal<string>('');

  readonly form = this.fb.nonNullable.group({
    senha: ['', [Validators.required, Validators.minLength(TAMANHO_MINIMO_DA_SENHA), cabeNoLimiteDeBytes]],
    confirmacao: ['', Validators.required]
  }, { validators: senhasIguais });

  campoInvalido(control: AbstractControl): boolean {
    return control.invalid && (control.dirty || control.touched);
  }

  confirmacaoInvalida(): boolean {
    const confirmacao = this.form.controls.confirmacao;
    return confirmacao.touched && (confirmacao.invalid || this.form.hasError('senhasDiferentes'));
  }

  enviar(): void {
    if (this.enviando()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.enviando.set(true);
    this.erro.set('');
    this.redefinicao
      .redefinir(this.token, this.form.controls.senha.value)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          // a senha sai da memória da tela assim que o servidor confirma
          this.form.reset();
          this.enviando.set(false);
          this.estado.set('concluido');
        },
        error: (err: unknown) => {
          this.enviando.set(false);
          if (err instanceof HttpErrorResponse && err.status === 401) {
            this.form.reset();
            this.estado.set('invalido');
            return;
          }
          this.erro.set(mensagemDeErro(err));
        }
      });
  }
}

function mensagemDeErro(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    if (err.status === 422) return `A senha não foi aceita: ela precisa ter de ${TAMANHO_MINIMO_DA_SENHA} a ${LIMITE_DE_BYTES_DA_SENHA} bytes.`;
  }
  return 'Não foi possível definir a senha agora. Tente novamente.';
}
