import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../services/auth.service';
import { MENSAGEM_SEM_PRONTUARIO, MeService, semProntuario } from '../../services/me.service';
import { MinhaConsulta } from '../../models/me.model';
import { SecaoDoLaudo, secoesDoLaudo } from './laudo';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'erro';

interface ConsultaDoPortal extends MinhaConsulta {
  secoes: SecaoDoLaudo[];
}

@Component({
  selector: 'app-portal',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './portal.component.html',
  styleUrls: ['./portal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PortalComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly me = inject(MeService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly usuario = this.auth.usuario;
  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;

  estado = signal<Estado>('carregando');
  consultas = signal<ConsultaDoPortal[]>([]);
  saindo = signal<boolean>(false);

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    this.estado.set('carregando');
    this.me.minhasConsultas()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (consultas) => {
          this.consultas.set(consultas.map(consulta => ({ ...consulta, secoes: secoesDoLaudo(consulta.laudo) })));
          this.estado.set('pronto');
        },
        error: (err: unknown) => this.estado.set(semProntuario(err) ? 'sem-prontuario' : 'erro')
      });
  }

  sair(): void {
    if (this.saindo()) return;
    this.saindo.set(true);
    this.auth.logout()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.router.navigateByUrl('/login'));
  }
}
