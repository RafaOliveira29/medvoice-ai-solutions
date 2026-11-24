import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminService } from '../../services/admin.service';
import { EspecialidadeCadastrada, NOME_MAXIMO, NOME_MINIMO } from '../../models/specialty.model';
import { detalheDoErro } from '../../utils/arquivo-pdf';

type Estado = 'carregando' | 'erro' | 'pronto';

interface Aviso {
  tipo: 'sucesso' | 'erro';
  texto: string;
}

const SEM_CONEXAO = 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
const NOME_INVALIDO = `Informe o nome, com ${NOME_MINIMO} a ${NOME_MAXIMO} caracteres e ao menos uma letra ou um número.`;

export function nomeValido(nome: string): boolean {
  const limpo = nome.trim();
  // o servidor gera o código pelo nome decomposto (NFKD) e sem acento: sem letra nem número sobra um código vazio, e ele recusa
  const decomposto = limpo.normalize('NFKD');
  return limpo.length >= NOME_MINIMO && limpo.length <= NOME_MAXIMO && /[a-z0-9]/i.test(decomposto);
}

function emOrdem(lista: EspecialidadeCadastrada[]): EspecialidadeCadastrada[] {
  return [...lista].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

function mensagemDoNome(err: unknown, acao: string): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return SEM_CONEXAO;
    if (err.status === 422) return NOME_INVALIDO;
    const detalhe = detalheDoErro(err);
    if (err.status === 409 && detalhe) return detalhe;
    if (err.status === 404) return 'Esta especialidade não existe mais.';
  }
  return `Não foi possível ${acao} a especialidade agora. Tente novamente.`;
}

function mensagemDaAcao(err: unknown, acao: string): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return SEM_CONEXAO;
    const detalhe = detalheDoErro(err);
    if (err.status === 409 && detalhe) return detalhe;
    if (err.status === 404) return 'Esta especialidade não existe mais.';
  }
  return `Não foi possível ${acao} a especialidade agora. Tente novamente.`;
}

@Component({
  selector: 'app-admin-especialidades',
  standalone: true,
  templateUrl: './admin-especialidades.component.html',
  styleUrls: ['./admin-especialidades.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminEspecialidadesComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly avisoEl = viewChild<ElementRef<HTMLElement>>('avisoDaAcao');

  readonly nomeMaximo = NOME_MAXIMO;

  readonly estado = signal<Estado>('carregando');
  readonly especialidades = signal<EspecialidadeCadastrada[]>([]);
  readonly aviso = signal<Aviso | null>(null);
  readonly ocupada = signal<string | null>(null);

  readonly novoNome = signal('');
  readonly erroDoNovo = signal<string | null>(null);
  readonly criando = signal(false);

  readonly editando = signal<string | null>(null);
  readonly nomeEditado = signal('');
  readonly erroDaEdicao = signal<string | null>(null);

  readonly exclusaoDe = signal<string | null>(null);

  readonly travada = computed(() => this.criando() || this.ocupada() !== null);

  readonly resumo = computed(() => {
    const lista = this.especialidades();
    const ativas = lista.filter(item => item.is_active).length;
    const total = `${lista.length} ${lista.length === 1 ? 'especialidade' : 'especialidades'}`;
    return `${total} · ${ativas} ${ativas === 1 ? 'ativa' : 'ativas'}`;
  });

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    this.estado.set('carregando');
    this.adminService
      .listarEspecialidades()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: lista => {
          this.especialidades.set(emOrdem(lista));
          this.estado.set('pronto');
        },
        error: () => this.estado.set('erro')
      });
  }

  medicos(item: EspecialidadeCadastrada): string {
    if (item.medicos === 0) return 'Nenhum médico';
    return `${item.medicos_ativos} ${item.medicos_ativos === 1 ? 'ativo' : 'ativos'} de ${item.medicos}`;
  }

  aoDigitarNovo(valor: string): void {
    this.novoNome.set(valor);
    this.erroDoNovo.set(null);
  }

  criar(): void {
    if (this.travada()) return;
    const nome = this.novoNome().trim();
    if (!nomeValido(nome)) {
      this.erroDoNovo.set(NOME_INVALIDO);
      return;
    }
    this.criando.set(true);
    this.aviso.set(null);
    this.adminService
      .criarEspecialidade({ name: nome })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: criada => {
          this.criando.set(false);
          this.novoNome.set('');
          this.especialidades.update(lista => emOrdem([...lista, criada]));
          this.aviso.set({ tipo: 'sucesso', texto: `Especialidade ${criada.name} adicionada.` });
        },
        error: (err: unknown) => {
          this.criando.set(false);
          this.erroDoNovo.set(mensagemDoNome(err, 'adicionar'));
        }
      });
  }

  editar(item: EspecialidadeCadastrada): void {
    if (this.travada()) return;
    this.exclusaoDe.set(null);
    this.aviso.set(null);
    this.editando.set(item.code);
    this.nomeEditado.set(item.name);
    this.erroDaEdicao.set(null);
    this.focar(`#nome-${item.code}`);
  }

  aoDigitarEdicao(valor: string): void {
    this.nomeEditado.set(valor);
    this.erroDaEdicao.set(null);
  }

  cancelarEdicao(): void {
    const code = this.editando();
    this.editando.set(null);
    this.erroDaEdicao.set(null);
    if (code) this.focar(`#renomear-${code}`);
  }

  salvarNome(item: EspecialidadeCadastrada): void {
    if (this.travada()) return;
    const nome = this.nomeEditado().trim();
    if (!nomeValido(nome)) {
      this.erroDaEdicao.set(NOME_INVALIDO);
      return;
    }
    if (nome === item.name) {
      this.cancelarEdicao();
      return;
    }
    this.ocupada.set(item.code);
    this.adminService
      .renomearEspecialidade(item.code, { name: nome })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: renomeada => {
          this.ocupada.set(null);
          this.editando.set(null);
          this.trocar(renomeada);
          this.aviso.set({ tipo: 'sucesso', texto: `${item.name} agora se chama ${renomeada.name}.` });
          this.focar(`#renomear-${renomeada.code}`);
        },
        error: (err: unknown) => {
          this.ocupada.set(null);
          this.erroDaEdicao.set(mensagemDoNome(err, 'renomear'));
        }
      });
  }

  alternarSituacao(item: EspecialidadeCadastrada): void {
    if (this.travada()) return;
    this.exclusaoDe.set(null);
    this.ocupada.set(item.code);
    this.aviso.set(null);
    const pedido = item.is_active ? this.adminService.inativarEspecialidade(item.code) : this.adminService.ativarEspecialidade(item.code);
    pedido.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: atualizada => {
        this.ocupada.set(null);
        this.trocar(atualizada);
        this.aviso.set({ tipo: 'sucesso', texto: `Especialidade ${atualizada.name} ${atualizada.is_active ? 'ativada' : 'inativada'}.` });
      },
      error: (err: unknown) => {
        this.ocupada.set(null);
        this.aviso.set({ tipo: 'erro', texto: mensagemDaAcao(err, item.is_active ? 'inativar' : 'ativar') });
      }
    });
  }

  pedirExclusao(item: EspecialidadeCadastrada): void {
    if (this.travada()) return;
    this.aviso.set(null);
    this.exclusaoDe.set(item.code);
    this.focar(`#cancelar-exclusao-${item.code}`);
  }

  cancelarExclusao(item: EspecialidadeCadastrada): void {
    this.exclusaoDe.set(null);
    this.focar(`#excluir-${item.code}`);
  }

  excluir(item: EspecialidadeCadastrada): void {
    if (this.travada()) return;
    this.ocupada.set(item.code);
    this.adminService
      .excluirEspecialidade(item.code)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.removida(item, `Especialidade ${item.name} excluída.`),
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse && err.status === 404) {
            this.removida(item, 'Esta especialidade já tinha sido excluída.');
            return;
          }
          this.ocupada.set(null);
          this.exclusaoDe.set(null);
          this.aviso.set({ tipo: 'erro', texto: mensagemDaAcao(err, 'excluir') });
          this.focarAviso();
        }
      });
  }

  private removida(item: EspecialidadeCadastrada, texto: string): void {
    this.ocupada.set(null);
    this.exclusaoDe.set(null);
    this.especialidades.update(lista => lista.filter(atual => atual.code !== item.code));
    this.aviso.set({ tipo: 'sucesso', texto });
    this.focarAviso();
  }

  private trocar(atualizada: EspecialidadeCadastrada): void {
    this.especialidades.update(lista => emOrdem(lista.map(atual => (atual.code === atualizada.code ? atualizada : atual))));
  }

  // os botões da confirmação somem da linha: o foco vai para o aviso, para o leitor de tela anunciar o resultado
  private focarAviso(): void {
    afterNextRender(() => this.avisoEl()?.nativeElement.focus(), { injector: this.injector });
  }

  private focar(seletor: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(seletor)?.focus(), { injector: this.injector });
  }
}
