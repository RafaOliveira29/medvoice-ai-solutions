import { Component, ChangeDetectionStrategy, DestroyRef, EventEmitter, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../services/auth.service';
import { UsuarioSessao } from '../../models/auth.model';

@Component({
  selector: 'app-login-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './login-form.component.html',
  styleUrls: ['./login-form.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LoginFormComponent {
  @Output() autenticado = new EventEmitter<UsuarioSessao>();

  isSubmitting = signal<boolean>(false);
  errorMessage = signal<string>('');

  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private destroyRef = inject(DestroyRef);

  loginForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required]
  });

  isFieldInvalid(field: 'email' | 'password'): boolean {
    const control = this.loginForm.controls[field];
    return control.invalid && (control.dirty || control.touched);
  }

  onSubmit(): void {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set('');
    const { email, password } = this.loginForm.getRawValue();

    this.auth.login(email.trim(), password)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (usuario) => {
          this.isSubmitting.set(false);
          this.loginForm.controls.password.reset();
          this.autenticado.emit(usuario);
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          this.loginForm.controls.password.reset();
          this.errorMessage.set(mensagemDeErro(err));
        }
      });
  }
}

function mensagemDeErro(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) {
      return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    }
    if (err.status === 401) {
      return 'E-mail ou senha inválidos.';
    }
    if (err.status === 429) {
      return `Conta temporariamente bloqueada. Tente novamente em ${tempoDeEspera(err.headers.get('Retry-After'))}.`;
    }
    const corpo: unknown = err.error;
    if (typeof corpo === 'object' && corpo !== null && 'detail' in corpo && typeof corpo.detail === 'string') {
      return corpo.detail;
    }
  }
  return 'Não foi possível entrar agora. Tente novamente.';
}

function tempoDeEspera(retryAfter: string | null): string {
  const segundos = Number(retryAfter);
  if (retryAfter === null || !Number.isFinite(segundos) || segundos <= 0) {
    return 'alguns minutos';
  }
  return `${Math.max(1, Math.ceil(segundos / 60))} min`;
}
