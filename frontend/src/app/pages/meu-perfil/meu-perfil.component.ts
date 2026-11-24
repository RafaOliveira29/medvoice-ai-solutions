import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NgxMaskDirective } from 'ngx-mask';
import { PerfilService } from '../../services/perfil.service';
import { AuthService } from '../../services/auth.service';
import { AtualizacaoDoPerfil, Perfil } from '../../models/perfil.model';
import { ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { camposRecusados } from '../../utils/erro-422';
import { detalheDoErro } from '../../utils/arquivo-pdf';
import { mensagemDeBloqueio } from '../../utils/bloqueio';
import { LIMITE_DE_BYTES_DA_SENHA, TAMANHO_MINIMO_DA_SENHA, cabeNoLimiteDeBytes, senhasIguais } from '../../utils/senha';

type Estado = 'carregando' | 'pronto' | 'erro';

export const MENSAGEM_SENHA_NAO_CONFERE = 'A senha atual não confere.';
const MENSAGEM_EMAIL_EM_USO = 'Este e-mail já pertence a outra conta.';
const MENSAGEM_SENHA_PARA_O_EMAIL = 'Para trocar o e-mail, informe a senha atual.';
const EMAIL_VALIDO = /^\S+@\S+\.\S+$/;

const ROTULO_DO_CAMPO: Record<string, string> = {
  name: 'o nome',
  email: 'o e-mail',
  phone: 'o telefone',
  senha_atual: 'a senha atual',
  nova_senha: 'a nova senha'
};

function nomeValido(control: AbstractControl<string>): ValidationErrors | null {
  const tamanho = control.value.trim().length;
  return tamanho < 2 || tamanho > 100 ? { nome: true } : null;
}

function emailValido(control: AbstractControl<string>): ValidationErrors | null {
  return EMAIL_VALIDO.test(control.value.trim()) ? null : { email: true };
}

function mesmoEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

@Component({
  selector: 'app-meu-perfil',
  standalone: true,
  imports: [ReactiveFormsModule, NgxMaskDirective],
  templateUrl: './meu-perfil.component.html',
  styleUrls: ['./meu-perfil.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MeuPerfilComponent implements OnInit {
  private readonly perfilService = inject(PerfilService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  readonly rotuloEspecialidade = ROTULO_ESPECIALIDADE;
  readonly tamanhoMinimoDaSenha = TAMANHO_MINIMO_DA_SENHA;
  readonly limiteDeBytesDaSenha = LIMITE_DE_BYTES_DA_SENHA;

  estado = signal<Estado>('carregando');
  perfil = signal<Perfil | null>(null);
  salvando = signal<boolean>(false);
  salvo = signal<boolean>(false);
  erro = signal<string>('');
  erroEmail = signal<string>('');
  erroSenhaAtual = signal<string>('');
  private senhaExigida = signal<boolean>(false);

  trocandoSenha = signal<boolean>(false);
  senhaTrocada = signal<boolean>(false);
  erroDaTroca = signal<string>('');
  erroDaSenhaAtualNaTroca = signal<string>('');

  form = this.fb.nonNullable.group({
    name: ['', [Validators.required, nomeValido]],
    email: ['', [Validators.required, Validators.maxLength(100), emailValido]],
    phone: ['', Validators.maxLength(20)],
    senha_atual: ['', [Validators.required, Validators.minLength(TAMANHO_MINIMO_DA_SENHA), cabeNoLimiteDeBytes]]
  });

  senhaForm = this.fb.nonNullable.group({
    atual: ['', [Validators.required, Validators.minLength(TAMANHO_MINIMO_DA_SENHA), cabeNoLimiteDeBytes]],
    senha: ['', [Validators.required, Validators.minLength(TAMANHO_MINIMO_DA_SENHA), cabeNoLimiteDeBytes]],
    confirmacao: ['', Validators.required]
  }, { validators: senhasIguais });

  private readonly emailDigitado = toSignal(this.form.controls.email.valueChanges, { initialValue: '' });
  readonly emailMudou = computed(() => {
    const perfil = this.perfil();
    return perfil !== null && !mesmoEmail(this.emailDigitado(), perfil.email);
  });
  readonly pedeSenhaAtual = computed(() => this.emailMudou() || this.senhaExigida());

  constructor() {
    effect(() => {
      if (!this.pedeSenhaAtual()) {
        this.form.controls.senha_atual.reset('');
        this.erroSenhaAtual.set('');
      }
    });
  }

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    this.estado.set('carregando');
    this.perfilService.meuPerfil()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (perfil) => {
          this.preencher(perfil);
          this.estado.set('pronto');
        },
        error: () => this.estado.set('erro')
      });
  }

  campoInvalido(control: AbstractControl): boolean {
    return control.invalid && (control.dirty || control.touched);
  }

  aoEditarEmail(): void {
    this.erroEmail.set('');
    this.salvo.set(false);
  }

  aoEditarSenhaAtual(): void {
    this.erroSenhaAtual.set('');
  }

  salvar(): void {
    if (this.salvando()) return;

    const { name, email, phone, senha_atual } = this.form.controls;
    const pedeSenha = this.pedeSenhaAtual();
    if (name.invalid || email.invalid || phone.invalid || (pedeSenha && senha_atual.invalid)) {
      this.form.markAllAsTouched();
      return;
    }

    const valor = this.form.getRawValue();
    const dados: AtualizacaoDoPerfil = { name: valor.name.trim(), email: valor.email.trim(), phone: valor.phone.trim() || null };
    if (pedeSenha) dados.senha_atual = valor.senha_atual;

    this.salvando.set(true);
    this.salvo.set(false);
    this.erro.set('');
    this.erroEmail.set('');
    this.erroSenhaAtual.set('');
    this.perfilService.atualizar(dados)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (perfil) => {
          this.senhaExigida.set(false);
          this.preencher(perfil);
          this.salvando.set(false);
          this.salvo.set(true);
          this.auth.revalidar();
        },
        error: (err: unknown) => this.falhou(err)
      });
  }

  confirmacaoDiferente(): boolean {
    const confirmacao = this.senhaForm.controls.confirmacao;
    return this.senhaForm.hasError('senhasDiferentes') && (confirmacao.dirty || confirmacao.touched);
  }

  aoEditarSenhaAtualDaTroca(): void {
    this.erroDaSenhaAtualNaTroca.set('');
  }

  trocarSenha(): void {
    if (this.trocandoSenha()) return;
    if (this.senhaForm.invalid) {
      this.senhaForm.markAllAsTouched();
      return;
    }

    const { atual, senha } = this.senhaForm.getRawValue();
    this.trocandoSenha.set(true);
    this.senhaTrocada.set(false);
    this.erroDaTroca.set('');
    this.erroDaSenhaAtualNaTroca.set('');
    this.auth.trocarSenha(atual, senha)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.trocandoSenha.set(false);
          this.senhaForm.reset();
          this.senhaTrocada.set(true);
        },
        error: (err: unknown) => {
          this.trocandoSenha.set(false);
          if (err instanceof HttpErrorResponse && err.status === 409) {
            this.erroDaSenhaAtualNaTroca.set(detalheDoErro(err) ?? MENSAGEM_SENHA_NAO_CONFERE);
            return;
          }
          this.erroDaTroca.set(mensagemDeErro(err, 'Não foi possível trocar a senha agora. Tente novamente.'));
        }
      });
  }

  private preencher(perfil: Perfil): void {
    this.perfil.set(perfil);
    this.form.reset({ name: perfil.name, email: perfil.email, phone: perfil.phone ?? '', senha_atual: '' });
  }

  private falhou(err: unknown): void {
    this.salvando.set(false);
    if (err instanceof HttpErrorResponse) {
      const detalhe = detalheDoErro(err);
      if (err.status === 409 && detalhe === MENSAGEM_SENHA_NAO_CONFERE) {
        this.erroSenhaAtual.set(detalhe);
        return;
      }
      if (err.status === 409) {
        this.erroEmail.set(detalhe ?? MENSAGEM_EMAIL_EM_USO);
        return;
      }
      if (err.status === 400) {
        this.senhaExigida.set(true);
        this.erroSenhaAtual.set(detalhe ?? MENSAGEM_SENHA_PARA_O_EMAIL);
        return;
      }
    }
    this.erro.set(mensagemDeErro(err, 'Não foi possível salvar agora. Tente novamente.'));
  }
}

function mensagemDeErro(err: unknown, generica: string): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    if (err.status === 429) return mensagemDeBloqueio(err.headers.get('Retry-After'));
    if (err.status === 422) {
      const campos = camposRecusados(err).map(campo => ROTULO_DO_CAMPO[campo]).filter((rotulo): rotulo is string => rotulo !== undefined);
      return campos.length > 0 ? `O servidor não aceitou ${campos.join(', ')}. Confira e tente de novo.` : 'Algum dado não foi aceito pelo servidor. Confira os campos e tente de novo.';
    }
  }
  return generica;
}
