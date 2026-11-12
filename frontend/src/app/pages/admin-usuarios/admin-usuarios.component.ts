import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, catchError, map, switchMap, tap } from 'rxjs';
import { AdminService } from '../../services/admin.service';
import { AdminUser, FiltroDeContas, ROTULO_PAPEL_PLURAL } from '../../models/admin.model';
import { PAPEIS, Papel } from '../../models/enums';
import { ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { ROTULO_PAPEL } from '../../components/sidebar/menu-por-papel';
import { LinkDeSenhaModalComponent } from '../../components/link-de-senha-modal/link-de-senha-modal.component';
import { ExcluirContaModalComponent } from '../../components/excluir-conta-modal/excluir-conta-modal.component';
import { detalheDoErro } from '../../utils/arquivo-pdf';
import { indiceDestino } from '../../utils/abas';

type Estado = 'carregando' | 'erro' | 'pronto';
type Situacao = 'ativos' | 'inativos' | 'todos';

interface Aba {
  valor: Papel | null;
  rotulo: string;
}

interface Aviso {
  tipo: 'sucesso' | 'erro';
  texto: string;
}

const ABAS: readonly Aba[] = [
  ...PAPEIS.map(papel => ({ valor: papel, rotulo: ROTULO_PAPEL_PLURAL[papel] })),
  { valor: null, rotulo: 'Todos' }
];

const SITUACOES: readonly { valor: Situacao; rotulo: string }[] = [
  { valor: 'ativos', rotulo: 'Ativos' },
  { valor: 'inativos', rotulo: 'Inativos' },
  { valor: 'todos', rotulo: 'Todos' }
];

function filtroDaUrl(params: ParamMap): FiltroDeContas {
  const role = params.get('role');
  const ativo = params.get('ativo');
  return {
    role: PAPEIS.find(papel => papel === role) ?? null,
    ativo: ativo === 'true' ? true : ativo === 'false' ? false : null
  };
}

@Component({
  selector: 'app-admin-usuarios',
  standalone: true,
  imports: [RouterLink, LinkDeSenhaModalComponent, ExcluirContaModalComponent],
  templateUrl: './admin-usuarios.component.html',
  styleUrls: ['./admin-usuarios.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminUsuariosComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly avisoEl = viewChild<ElementRef<HTMLElement>>('avisoDaAcao');
  private origemDoModal: HTMLElement | null = null;

  readonly abas = ABAS;
  readonly situacoes = SITUACOES;
  readonly rotuloPapel = ROTULO_PAPEL;
  readonly rotuloEspecialidade = ROTULO_ESPECIALIDADE;

  readonly filtro = signal<FiltroDeContas>({ role: null, ativo: null });
  readonly estado = signal<Estado>('carregando');
  readonly contas = signal<AdminUser[]>([]);
  readonly ocupada = signal<number | null>(null);
  readonly aviso = signal<Aviso | null>(null);
  readonly linkPara = signal<AdminUser | null>(null);
  readonly exclusaoDe = signal<AdminUser | null>(null);

  readonly situacao = computed<Situacao>(() => {
    const ativo = this.filtro().ativo;
    return ativo === true ? 'ativos' : ativo === false ? 'inativos' : 'todos';
  });

  readonly resumo = computed(() => {
    const total = this.contas().length;
    return `${total} ${total === 1 ? 'conta' : 'contas'}`;
  });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(
        map(filtroDaUrl),
        tap(filtro => this.filtro.set(filtro)),
        switchMap(filtro => this.carregar(filtro)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  escolherAba(valor: Papel | null): void {
    if (valor === this.filtro().role) return;
    this.router.navigate([], { relativeTo: this.route, queryParams: { role: valor }, queryParamsHandling: 'merge' });
  }

  aoTeclarNaAba(evento: KeyboardEvent): void {
    const atual = ABAS.findIndex(aba => aba.valor === this.filtro().role);
    const destino = indiceDestino(evento.key, atual, ABAS.length);
    if (destino === null) return;
    evento.preventDefault();
    this.escolherAba(ABAS[destino].valor);
    const lista = (evento.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    lista?.item(destino)?.focus();
  }

  escolherSituacao(valor: string): void {
    const ativo = valor === 'ativos' ? 'true' : valor === 'inativos' ? 'false' : null;
    this.router.navigate([], { relativeTo: this.route, queryParams: { ativo }, queryParamsHandling: 'merge' });
  }

  recarregar(): void {
    this.carregar(this.filtro()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  daEquipe(conta: AdminUser): boolean {
    return conta.role === 'medico' || conta.role === 'recepcionista';
  }

  podeGerarLink(conta: AdminUser): boolean {
    return this.daEquipe(conta) && conta.is_active && !conta.tem_senha;
  }

  alternarSituacao(conta: AdminUser): void {
    if (this.ocupada() !== null) return;
    this.ocupada.set(conta.id);
    this.aviso.set(null);
    const pedido = conta.is_active ? this.adminService.inativar(conta.id) : this.adminService.ativar(conta.id);
    pedido.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: atualizada => {
        this.ocupada.set(null);
        this.contas.update(lista => lista.map(item => (item.id === atualizada.id ? atualizada : item)));
        const semSenha = atualizada.is_active && this.podeGerarLink(atualizada) ? ' Ela ainda não tem senha: gere um novo link de senha.' : '';
        this.aviso.set({ tipo: 'sucesso', texto: `Conta de ${atualizada.name} ${atualizada.is_active ? 'ativada' : 'inativada'}.${semSenha}` });
      },
      error: (err: unknown) => {
        this.ocupada.set(null);
        this.aviso.set({ tipo: 'erro', texto: mensagemDaAcao(err, conta.is_active ? 'inativar' : 'ativar') });
      }
    });
  }

  abrirLink(conta: AdminUser, evento: Event): void {
    this.lembrarOrigem(evento);
    this.linkPara.set(conta);
  }

  fecharLink(): void {
    this.linkPara.set(null);
    this.devolverFoco();
  }

  abrirExclusao(conta: AdminUser, evento: Event): void {
    this.lembrarOrigem(evento);
    this.aviso.set(null);
    this.exclusaoDe.set(conta);
  }

  fecharExclusao(): void {
    this.exclusaoDe.set(null);
    this.devolverFoco();
  }

  inativarEmVezDeExcluir(conta: AdminUser): void {
    this.fecharExclusao();
    if (conta.is_active) this.alternarSituacao(conta);
  }

  aoExcluir(conta: AdminUser): void {
    this.exclusaoDe.set(null);
    this.origemDoModal = null;
    this.contas.update(lista => lista.filter(item => item.id !== conta.id));
    this.aviso.set({ tipo: 'sucesso', texto: `Conta de ${conta.name} excluída.` });
    // a linha do botão sumiu: o foco vai para o aviso, para o leitor de tela anunciar o que aconteceu
    afterNextRender(() => this.avisoEl()?.nativeElement.focus(), { injector: this.injector });
  }

  private lembrarOrigem(evento: Event): void {
    this.origemDoModal = evento.currentTarget instanceof HTMLElement ? evento.currentTarget : null;
  }

  private devolverFoco(): void {
    const origem = this.origemDoModal;
    this.origemDoModal = null;
    if (origem?.isConnected) afterNextRender(() => origem.focus(), { injector: this.injector });
  }

  private carregar(filtro: FiltroDeContas): Observable<unknown> {
    this.estado.set('carregando');
    return this.adminService.listarContas(filtro).pipe(
      tap(contas => {
        this.contas.set(contas);
        this.estado.set('pronto');
      }),
      catchError(() => {
        this.estado.set('erro');
        return EMPTY;
      })
    );
  }
}

function mensagemDaAcao(err: unknown, acao: 'inativar' | 'ativar'): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
    const detalhe = detalheDoErro(err);
    if ((err.status === 400 || err.status === 409) && detalhe) return detalhe;
    if (err.status === 404) return 'Esta conta não existe mais.';
  }
  return `Não foi possível ${acao} a conta agora. Tente novamente.`;
}
