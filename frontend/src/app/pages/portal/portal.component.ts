import { Component, ChangeDetectionStrategy, DestroyRef, Injector, OnInit, afterNextRender, computed, inject, signal } from '@angular/core';
import { DatePipe, NgFor } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { NgxMaskDirective } from 'ngx-mask';
import { AuthService } from '../../services/auth.service';
import { MENSAGEM_SEM_PRONTUARIO, MeService, semProntuario } from '../../services/me.service';
import { AtualizacaoDoCadastro, MeuCadastro, MinhaConsulta } from '../../models/me.model';
import { SecaoDoLaudo, secoesDoLaudo } from './laudo';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'erro';

interface ConsultaDoPortal extends MinhaConsulta {
  secoes: SecaoDoLaudo[];
}

interface CadastroDoFormulario {
  age: number | null;
  gender: string;
  phone: string;
  observations: string;
}

const LIMITE_DAS_OBSERVACOES = 1000;

@Component({
  selector: 'app-portal',
  standalone: true,
  imports: [DatePipe, NgFor, ReactiveFormsModule, NgxMaskDirective],
  templateUrl: './portal.component.html',
  styleUrls: ['./portal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PortalComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly me = inject(MeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private fragmento: string | null = null;

  readonly usuario = this.auth.usuario;
  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;
  readonly limiteDasObservacoes = LIMITE_DAS_OBSERVACOES;

  estado = signal<Estado>('carregando');
  cadastro = signal<MeuCadastro | null>(null);
  telefone = computed(() => formatarTelefone(this.cadastro()?.phone ?? null));
  consultas = signal<ConsultaDoPortal[]>([]);
  editando = signal<boolean>(false);
  salvando = signal<boolean>(false);
  salvo = signal<boolean>(false);
  errorMessage = signal<string>('');
  saindo = signal<boolean>(false);

  cadastroForm = this.fb.nonNullable.group({
    age: [null as number | null, [Validators.min(0), Validators.max(150), Validators.pattern(/^\d+$/)]],
    gender: [''],
    phone: [''],
    observations: ['', Validators.maxLength(LIMITE_DAS_OBSERVACOES)]
  });

  ngOnInit(): void {
    this.route.fragment
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(fragmento => {
        this.fragmento = fragmento;
        this.rolarAteOFragmento();
      });
    this.carregar();
  }

  carregar(): void {
    this.estado.set('carregando');
    forkJoin({ cadastro: this.me.meuCadastro(), consultas: this.me.minhasConsultas() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ cadastro, consultas }) => {
          this.cadastro.set(cadastro);
          this.consultas.set(consultas.map(consulta => ({ ...consulta, secoes: secoesDoLaudo(consulta.laudo) })));
          this.estado.set('pronto');
          this.rolarAteOFragmento();
        },
        error: (err: unknown) => this.estado.set(semProntuario(err) ? 'sem-prontuario' : 'erro')
      });
  }

  campoInvalido(control: AbstractControl): boolean {
    return control.invalid && (control.dirty || control.touched);
  }

  editar(): void {
    const cadastro = this.cadastro();
    this.cadastroForm.reset({
      age: cadastro?.age ?? null,
      gender: cadastro?.gender ?? '',
      phone: cadastro?.phone ?? '',
      observations: cadastro?.observations ?? ''
    });
    this.errorMessage.set('');
    this.salvo.set(false);
    this.editando.set(true);
  }

  cancelar(): void {
    this.editando.set(false);
    this.errorMessage.set('');
  }

  salvar(): void {
    if (this.cadastroForm.invalid) {
      this.cadastroForm.markAllAsTouched();
      return;
    }

    this.salvando.set(true);
    this.errorMessage.set('');
    this.me.atualizarCadastro(paraAtualizacao(this.cadastroForm.getRawValue()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (cadastro) => {
          this.cadastro.set(cadastro);
          this.salvando.set(false);
          this.editando.set(false);
          this.salvo.set(true);
        },
        error: (err: unknown) => {
          this.salvando.set(false);
          if (semProntuario(err)) {
            this.estado.set('sem-prontuario');
            return;
          }
          this.errorMessage.set(mensagemDeErro(err));
        }
      });
  }

  // "Meus dados" no menu é /portal#meus-dados: o card só existe depois que os dados chegam, por isso a rolagem espera o desenho.
  private rolarAteOFragmento(): void {
    const fragmento = this.fragmento;
    if (!fragmento || this.estado() !== 'pronto') return;
    afterNextRender(() => document.getElementById(fragmento)?.scrollIntoView({ block: 'start' }), { injector: this.injector });
  }

  sair(): void {
    if (this.saindo()) return;
    this.saindo.set(true);
    this.auth.logout()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.router.navigateByUrl('/login'));
  }
}

// O paciente vê os valores atuais antes de editar: o campo que ele apaga vai como null e limpa o dado.
function paraAtualizacao(valor: CadastroDoFormulario): AtualizacaoDoCadastro {
  return {
    age: valor.age,
    gender: valor.gender.trim() || null,
    phone: valor.phone.trim() || null,
    observations: valor.observations.trim() || null
  };
}

// Formata aqui, e não com o pipe do ngx-mask: o pipe levaria o código dele para o pacote inicial do app.
function formatarTelefone(telefone: string | null): string {
  if (!telefone) return '—';
  const digitos = telefone.replace(/\D/g, '');
  if (digitos.length === 11) return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7)}`;
  if (digitos.length === 10) return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  return telefone;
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
  return 'Não foi possível salvar agora. Tente novamente.';
}
