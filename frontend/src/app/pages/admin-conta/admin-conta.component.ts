import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminService } from '../../services/admin.service';
import { AdminUser, AlteracaoDeConta, NovaConta, PapelDaEquipe } from '../../models/admin.model';
import { EspecialidadeCadastrada } from '../../models/specialty.model';
import { ROTULO_PAPEL } from '../../components/sidebar/menu-por-papel';
import { LinkDeSenhaModalComponent } from '../../components/link-de-senha-modal/link-de-senha-modal.component';
import { detalheDoErro } from '../../utils/arquivo-pdf';
import { camposRecusados } from '../../utils/erro-422';

type Estado = 'carregando' | 'erro' | 'pronto' | 'fora-do-painel';
type EstadoDaLista = 'ocioso' | 'carregando' | 'erro' | 'pronto';

export const CRM_VALIDO = /^\d{4,7}-[A-Za-z]{2}$/;
const EMAIL_VALIDO = /^\S+@\S+\.\S+$/;
const DURACAO_PADRAO = 30;
const ESPECIALIDADE_NAO_CADASTRADA = 'Especialidade não cadastrada.';
const ESPECIALIDADE_INATIVA = /^A especialidade .+ está inativa\./;

export function erroDaEspecialidade(err: unknown): string | null {
  if (!(err instanceof HttpErrorResponse)) return null;
  const detalhe = detalheDoErro(err);
  if (detalhe === null) return null;
  if (err.status === 400 && detalhe === ESPECIALIDADE_NAO_CADASTRADA) return detalhe;
  if (err.status === 409 && ESPECIALIDADE_INATIVA.test(detalhe)) return detalhe;
  return null;
}

const ROTULO_DO_CAMPO: Record<string, string> = {
  name: 'o nome',
  email: 'o e-mail',
  role: 'o papel',
  specialty: 'a especialidade',
  crm: 'o CRM (formato 123456-SP)',
  duracao_consulta_min: 'a duração da consulta (10 a 240 minutos)'
};

function semEspacosNasPontas(padrao: RegExp) {
  return (control: AbstractControl<string>) => (control.value && !padrao.test(control.value.trim()) ? { pattern: true } : null);
}

@Component({
  selector: 'app-admin-conta',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, LinkDeSenhaModalComponent],
  templateUrl: './admin-conta.component.html',
  styleUrls: ['./admin-conta.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminContaComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly avisoDeCriada = viewChild<ElementRef<HTMLElement>>('avisoDeCriada');
  private readonly botaoDoLink = viewChild<ElementRef<HTMLButtonElement>>('botaoDoLink');

  readonly rotuloPapel = ROTULO_PAPEL;

  readonly contaId = Number(this.route.snapshot.paramMap.get('id')) || null;
  readonly edicao = this.contaId !== null;
  readonly criada = this.route.snapshot.queryParamMap.get('criada') === '1';

  readonly estado = signal<Estado>(this.edicao ? 'carregando' : 'pronto');
  readonly conta = signal<AdminUser | null>(null);
  readonly salvando = signal<boolean>(false);
  readonly erro = signal<string>('');
  readonly salvo = signal<boolean>(false);
  readonly mostrarLink = signal<boolean>(false);
  readonly papel = signal<PapelDaEquipe>('medico');
  readonly estadoDaLista = signal<EstadoDaLista>('ocioso');
  readonly todasEspecialidades = signal<EspecialidadeCadastrada[]>([]);
  readonly erroNaEspecialidade = signal<string | null>(null);

  // só as ativas se escolhem; a inativa que a conta já tem continua na lista, para a edição não trocá-la sem querer
  readonly especialidades = computed(() => {
    const atual = this.conta()?.specialty ?? null;
    return this.todasEspecialidades().filter(item => item.is_active || item.code === atual);
  });

  readonly podeGerarLink = computed(() => {
    const conta = this.conta();
    return conta !== null && conta.is_active && !conta.tem_senha;
  });

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(100)]],
    email: ['', [Validators.required, Validators.maxLength(100), semEspacosNasPontas(EMAIL_VALIDO)]],
    role: ['medico' as PapelDaEquipe, Validators.required],
    specialty: ['', Validators.required],
    crm: ['', [Validators.required, semEspacosNasPontas(CRM_VALIDO)]],
    duracao: [DURACAO_PADRAO, [Validators.required, Validators.min(10), Validators.max(240), Validators.pattern(/^\d+$/)]]
  });

  ngOnInit(): void {
    this.form.controls.role.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(papel => this.aplicarPapel(papel));
    this.form.controls.specialty.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.erroNaEspecialidade.set(null));
    this.aplicarPapel(this.form.controls.role.value);
    if (this.edicao) this.carregar();
  }

  fecharLink(): void {
    this.mostrarLink.set(false);
    afterNextRender(() => this.botaoDoLink()?.nativeElement.focus(), { injector: this.injector });
  }

  carregarEspecialidades(depoisDoErro = false): void {
    this.estadoDaLista.set('carregando');
    this.adminService
      .listarEspecialidades()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: lista => {
          this.todasEspecialidades.set(lista);
          this.estadoDaLista.set('pronto');
          const escolhida = this.form.controls.specialty;
          if (depoisDoErro && !this.especialidades().some(item => item.code === escolhida.value)) escolhida.setValue('', { emitEvent: false });
        },
        error: () => this.estadoDaLista.set('erro')
      });
  }

  rotuloDaOpcao(item: EspecialidadeCadastrada): string {
    return item.is_active ? item.name : `${item.name} (inativa)`;
  }

  campoInvalido(control: AbstractControl): boolean {
    return control.invalid && (control.dirty || control.touched);
  }

  carregar(): void {
    if (this.contaId === null) return;
    this.estado.set('carregando');
    this.adminService
      .verConta(this.contaId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: conta => {
          this.conta.set(conta);
          if (conta.role !== 'medico' && conta.role !== 'recepcionista') {
            this.estado.set('fora-do-painel');
            return;
          }
          this.form.reset({
            name: conta.name,
            email: conta.email,
            role: conta.role,
            specialty: conta.specialty ?? '',
            crm: conta.crm ?? '',
            duracao: conta.duracao_consulta_min ?? DURACAO_PADRAO
          });
          this.form.controls.role.disable({ emitEvent: false });
          this.aplicarPapel(conta.role);
          this.estado.set('pronto');
          if (this.criada) afterNextRender(() => this.avisoDeCriada()?.nativeElement.focus(), { injector: this.injector });
        },
        error: (err: unknown) => {
          this.erro.set(err instanceof HttpErrorResponse && err.status === 404 ? 'Conta não encontrada.' : 'Não foi possível carregar a conta.');
          this.estado.set('erro');
        }
      });
  }

  salvar(): void {
    if (this.salvando()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.salvando.set(true);
    this.erro.set('');
    this.salvo.set(false);
    const contaId = this.contaId;
    if (contaId === null) {
      this.adminService
        .criarConta(this.novaConta())
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: criada => this.router.navigate(['/admin/usuarios', criada.id, 'editar'], { queryParams: { criada: 1 }, replaceUrl: true }),
          error: (err: unknown) => this.falhou(err)
        });
      return;
    }
    this.adminService
      .editarConta(contaId, this.alteracao())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: conta => {
          this.conta.set(conta);
          this.salvando.set(false);
          this.salvo.set(true);
          this.form.markAsPristine();
        },
        error: (err: unknown) => this.falhou(err)
      });
  }

  private aplicarPapel(papel: PapelDaEquipe): void {
    this.papel.set(papel);
    const dadosDoMedico = [this.form.controls.specialty, this.form.controls.crm, this.form.controls.duracao];
    // controle desabilitado não valida nem entra no valor: a conta de recepção nunca leva CRM nem especialidade
    for (const control of dadosDoMedico) {
      if (papel === 'medico') control.enable({ emitEvent: false });
      else control.disable({ emitEvent: false });
    }
    const contaConhecida = !this.edicao || this.conta() !== null;
    if (papel === 'medico' && contaConhecida && this.estadoDaLista() === 'ocioso') this.carregarEspecialidades();
  }

  private dadosDoMedico(): Pick<NovaConta, 'specialty' | 'crm' | 'duracao_consulta_min'> {
    const valor = this.form.getRawValue();
    return {
      specialty: valor.specialty || undefined,
      crm: valor.crm.trim(),
      duracao_consulta_min: Number(valor.duracao)
    };
  }

  private novaConta(): NovaConta {
    const valor = this.form.getRawValue();
    const base: NovaConta = { name: valor.name.trim(), email: valor.email.trim(), role: valor.role };
    return valor.role === 'medico' ? { ...base, ...this.dadosDoMedico() } : base;
  }

  private alteracao(): AlteracaoDeConta {
    const valor = this.form.getRawValue();
    const base: AlteracaoDeConta = { name: valor.name.trim(), email: valor.email.trim() };
    return this.papel() === 'medico' ? { ...base, ...this.dadosDoMedico() } : base;
  }

  private falhou(err: unknown): void {
    this.salvando.set(false);
    const daEspecialidade = erroDaEspecialidade(err);
    if (daEspecialidade === null) {
      this.erro.set(mensagemDeErro(err));
      return;
    }
    this.erroNaEspecialidade.set(daEspecialidade);
    this.carregarEspecialidades(true);
  }
}

function mensagemDeErro(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    if (err.status === 422) {
      const campos = camposRecusados(err).map(campo => ROTULO_DO_CAMPO[campo]).filter((rotulo): rotulo is string => rotulo !== undefined);
      return campos.length > 0 ? `O servidor não aceitou ${campos.join(', ')}. Confira e tente de novo.` : 'Algum dado não foi aceito pelo servidor. Confira os campos e tente de novo.';
    }
    const detalhe = detalheDoErro(err);
    if ((err.status === 400 || err.status === 409) && detalhe) return detalhe;
    if (err.status === 404) return 'Esta conta não existe mais.';
  }
  return 'Não foi possível salvar a conta agora. Tente novamente.';
}
