import { Component, ChangeDetectionStrategy, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { MarcaComponent } from '../marca/marca.component';
import { ItemMenu, MENU_POR_PAPEL, ROTULO_PAPEL } from './menu-por-papel';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterModule, MarcaComponent],
  templateUrl: './sidebar.component.html',
  styleUrls: ['./sidebar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-collapsed]': 'recolhida()', '[class.is-open]': 'aberta()' }
})
export class SidebarComponent {
  private static readonly STORAGE_KEY = 'medvoice-sidebar-collapsed';
  private static readonly LARGURA_DA_GAVETA = '(max-width: 767.98px)';

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly aberta = input(false);
  // Tocar no item da página atual não gera NavigationEnd: a gaveta precisa do aviso para fechar.
  readonly itemEscolhido = output<void>();

  private readonly modoGaveta = signal<boolean>(false);
  collapsed = signal<boolean>(this.readInitialState());
  saindo = signal<boolean>(false);

  // Na gaveta do celular o menu abre sempre inteiro; recolher em ícones é preferência só do computador.
  readonly recolhida = computed(() => !this.modoGaveta() && this.collapsed());

  readonly usuario = this.auth.usuario;
  readonly inicio = computed(() => this.auth.rotaInicial());

  readonly itens = computed<readonly ItemMenu[]>(() => {
    const papel = this.auth.papel();
    return papel === null ? [] : MENU_POR_PAPEL[papel];
  });

  readonly rotuloPapel = computed(() => {
    const papel = this.auth.papel();
    return papel === null ? '' : ROTULO_PAPEL[papel];
  });

  private readonly url = toSignal(
    this.router.events.pipe(
      filter(evento => evento instanceof NavigationEnd),
      map(() => this.router.url)
    ),
    { initialValue: this.router.url }
  );

  // Vence a rota mais longa que contém a URL: em /patients/new acende só "Novo paciente", e "Pacientes" segue aceso no perfil e nas consultas.
  readonly rotaAtiva = computed(() => {
    const caminho = this.url().split(/[?#]/)[0];
    return this.itens()
      .map(item => item.rota)
      .filter(rota => caminho === rota || caminho.startsWith(`${rota}/`))
      .reduce<string | null>((maisLonga, rota) => (maisLonga === null || rota.length > maisLonga.length ? rota : maisLonga), null);
  });

  // Dois itens na mesma tela (Início e Meus dados, no portal) se separam pelo fragmento da URL.
  private readonly fragmentoAtivo = computed(() => this.url().split('#')[1] ?? null);

  constructor() {
    if (typeof window.matchMedia !== 'function') return;
    const gaveta = window.matchMedia(SidebarComponent.LARGURA_DA_GAVETA);
    this.modoGaveta.set(gaveta.matches);
    const aoMudar = (evento: MediaQueryListEvent): void => this.modoGaveta.set(evento.matches);
    gaveta.addEventListener('change', aoMudar);
    this.destroyRef.onDestroy(() => gaveta.removeEventListener('change', aoMudar));
  }

  ativo(item: ItemMenu): boolean {
    return item.rota === this.rotaAtiva() && (item.fragmento ?? null) === this.fragmentoAtivo();
  }

  toggle(): void {
    const next = !this.collapsed();
    this.collapsed.set(next);
    try {
      localStorage.setItem(SidebarComponent.STORAGE_KEY, next ? '1' : '0');
    } catch {
    }
  }

  sair(): void {
    if (this.saindo()) return;
    this.saindo.set(true);
    this.auth.logout()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.router.navigateByUrl('/login'));
  }

  private readInitialState(): boolean {
    try {
      return localStorage.getItem(SidebarComponent.STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }
}
