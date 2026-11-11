import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, NgFor } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgxMaskDirective } from 'ngx-mask';
import { OnboardingService } from '../../services/onboarding.service';
import { AuthService } from '../../services/auth.service';
import { CadastroDoPaciente } from '../../models/onboarding.model';
import { PASSOS, PassoDoAcesso, indiceDoPasso } from './passos';
import { MarcaComponent } from '../../components/marca/marca.component';
import { Andamento, apagarAndamento, guardarAndamento, lerAndamento } from './andamento';

type Estado = 'carregando' | 'pronto' | 'invalido' | 'expirado' | 'sem-conexao';

interface Paciente {
  nome: string;
  email_mascarado: string;
}

interface CadastroDoFormulario {
  age: number | null;
  gender: string;
  phone: string;
  observations: string;
}

const TAMANHO_MINIMO_DA_SENHA = 8;
const LIMITE_DE_BYTES_DA_SENHA = 72;
const LIMITE_DAS_OBSERVACOES = 1000;

@Component({
  selector: 'app-primeiro-acesso',
  standalone: true,
  imports: [DatePipe, NgFor, ReactiveFormsModule, RouterLink, NgxMaskDirective, MarcaComponent],
  templateUrl: './primeiro-acesso.component.html',
  styleUrls: ['./primeiro-acesso.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PrimeiroAcessoComponent implements OnInit {
  readonly passos = PASSOS;
  readonly tamanhoMinimoDaSenha = TAMANHO_MINIMO_DA_SENHA;
  readonly limiteDeBytesDaSenha = LIMITE_DE_BYTES_DA_SENHA;
  readonly limiteDasObservacoes = LIMITE_DAS_OBSERVACOES;

  estado = signal<Estado>('carregando');
  paciente = signal<Paciente | null>(null);
  validade = signal<string | null>(null);
  passo = signal<number>(0);
  passoAtual = computed(() => PASSOS[this.passo()].id);
  enviando = signal<boolean>(false);
  errorMessage = signal<string>('');

  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private auth = inject(AuthService);
  readonly rotaInicial = computed(() => this.auth.rotaInicial());
  private onboarding = inject(OnboardingService);
  private fb = inject(FormBuilder);
  private destroyRef = inject(DestroyRef);

  private tokenDoLink = this.route.snapshot.paramMap.get('token');
  private andamento: Andamento | null = null;

  cadastroForm = this.fb.nonNullable.group({
    age: [null as number | null, [Validators.min(0), Validators.max(150), Validators.pattern(/^\d+$/)]],
    gender: [''],
    phone: [''],
    observations: ['', Validators.maxLength(LIMITE_DAS_OBSERVACOES)]
  });

  senhaForm = this.fb.nonNullable.group({
    senha: ['', [Validators.required, Validators.minLength(TAMANHO_MINIMO_DA_SENHA), cabeNoLimiteDeBytes]],
    confirmacao: ['', Validators.required]
  }, { validators: senhasIguais });

  ngOnInit(): void {
    if (this.tokenDoLink) {
      this.espiar();
      return;
    }
    const andamento = lerAndamento();
    if (andamento) {
      this.retomar(andamento);
    } else {
      this.estado.set('invalido');
    }
  }

  campoInvalido(control: AbstractControl): boolean {
    return control.invalid && (control.dirty || control.touched);
  }

  espiar(): void {
    const token = this.tokenDoLink;
    if (!token) return;

    this.estado.set('carregando');
    this.onboarding.espiar(token)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (acesso) => {
          this.paciente.set({ nome: acesso.nome, email_mascarado: acesso.email_mascarado });
          this.validade.set(acesso.expira_em);
          this.passo.set(0);
          this.estado.set('pronto');
        },
        error: (err: unknown) => this.estado.set(semConexao(err) ? 'sem-conexao' : 'invalido')
      });
  }

  comecar(): void {
    const token = this.tokenDoLink;
    const paciente = this.paciente();
    if (!token || !paciente) return;

    this.iniciarEnvio();
    this.onboarding.iniciar(token)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resposta) => {
          const andamento: Andamento = { access_token: resposta.access_token, ...paciente, passo: 'cadastro' };
          guardarAndamento(andamento);
          this.retomar(andamento);
          // O token do link sai da barra e do histórico só depois da troca: daqui em diante, o F5 retoma pelo andamento guardado.
          this.router.navigate(['/acesso'], { replaceUrl: true });
        },
        error: (err: unknown) => this.falhou(err, 'invalido')
      });
  }

  salvarCadastro(): void {
    const tokenDeOnboarding = this.andamento?.access_token;
    if (this.cadastroForm.invalid || !tokenDeOnboarding) {
      this.cadastroForm.markAllAsTouched();
      return;
    }

    this.iniciarEnvio();
    this.onboarding.completarCadastro(tokenDeOnboarding, somenteOsPreenchidos(this.cadastroForm.getRawValue()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.avancarPara('senha'),
        error: (err: unknown) => this.falhou(err, 'expirado')
      });
  }

  criarSenha(): void {
    const tokenDeOnboarding = this.andamento?.access_token;
    if (this.senhaForm.invalid || !tokenDeOnboarding) {
      this.senhaForm.markAllAsTouched();
      return;
    }

    this.iniciarEnvio();
    this.onboarding.definirSenha(tokenDeOnboarding, this.senhaForm.getRawValue().senha)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          // O passo de agendar não é guardado: com a sessão aberta, um F5 cai no /portal, o mesmo destino do "Agora não".
          apagarAndamento();
          this.enviando.set(false);
          this.passo.set(indiceDoPasso('agendar'));
        },
        error: (err: unknown) => {
          this.senhaForm.reset();
          this.falhou(err, 'expirado');
        }
      });
  }

  private retomar(andamento: Andamento): void {
    this.andamento = andamento;
    this.paciente.set({ nome: andamento.nome, email_mascarado: andamento.email_mascarado });
    this.passo.set(indiceDoPasso(andamento.passo));
    this.enviando.set(false);
    this.estado.set('pronto');
  }

  private avancarPara(passo: PassoDoAcesso): void {
    if (!this.andamento) return;
    const andamento: Andamento = { ...this.andamento, passo };
    guardarAndamento(andamento);
    this.retomar(andamento);
  }

  private iniciarEnvio(): void {
    this.enviando.set(true);
    this.errorMessage.set('');
  }

  private falhou(err: unknown, estadoNo401: Estado): void {
    this.enviando.set(false);
    if (err instanceof HttpErrorResponse && err.status === 401) {
      apagarAndamento();
      this.estado.set(estadoNo401);
      return;
    }
    this.errorMessage.set(mensagemDeErro(err));
  }
}

// Campo em branco fica de fora do pedido: o servidor mantém o que a recepção já tinha gravado nele.
function somenteOsPreenchidos(valor: CadastroDoFormulario): CadastroDoPaciente {
  const cadastro: CadastroDoPaciente = {};
  if (valor.age !== null) cadastro.age = valor.age;
  if (valor.gender.trim()) cadastro.gender = valor.gender.trim();
  if (valor.phone.trim()) cadastro.phone = valor.phone.trim();
  if (valor.observations.trim()) cadastro.observations = valor.observations.trim();
  return cadastro;
}

function cabeNoLimiteDeBytes(control: AbstractControl<string>): ValidationErrors | null {
  return new TextEncoder().encode(control.value).length > LIMITE_DE_BYTES_DA_SENHA ? { bytes: true } : null;
}

function senhasIguais(grupo: AbstractControl): ValidationErrors | null {
  const senha: unknown = grupo.get('senha')?.value;
  const confirmacao: unknown = grupo.get('confirmacao')?.value;
  return confirmacao && senha !== confirmacao ? { senhasDiferentes: true } : null;
}

function semConexao(err: unknown): boolean {
  return !(err instanceof HttpErrorResponse) || err.status === 0 || err.status >= 500;
}

function mensagemDeErro(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) {
      return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    }
    if (err.status === 422) {
      return 'Algum dado não foi aceito. Confira os campos e tente novamente.';
    }
  }
  return 'Não foi possível concluir agora. Tente novamente.';
}
