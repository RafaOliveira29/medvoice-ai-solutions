import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { MarcaComponent } from './components/marca/marca.component';
import { SidebarComponent } from './components/sidebar/sidebar.component';
import { AuthService } from './services/auth.service';
import { CarregandoService } from './services/carregando.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, SidebarComponent, MarcaComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'fecharMenu()' }
})
export class App {
  protected readonly title = signal('MedVoice AI Solutions');
  protected readonly auth = inject(AuthService);
  protected readonly carregando = inject(CarregandoService);
  protected readonly menuAberto = signal(false);

  constructor() {
    inject(Router).events
      .pipe(
        filter(evento => evento instanceof NavigationEnd),
        takeUntilDestroyed()
      )
      .subscribe(() => this.fecharMenu());
  }

  protected abrirMenu(): void {
    this.menuAberto.set(true);
  }

  protected fecharMenu(): void {
    this.menuAberto.set(false);
  }
}
