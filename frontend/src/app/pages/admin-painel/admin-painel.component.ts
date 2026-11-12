import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminService } from '../../services/admin.service';
import { Painel, ROTULO_PAPEL_PLURAL } from '../../models/admin.model';
import { PAPEIS, STATUS_AGENDAMENTO, STATUS_CONSULTA } from '../../models/enums';
import { ROTULO_STATUS_CONSULTA } from '../../models/consultation.model';
import { ROTULO_STATUS_AGENDAMENTO } from '../../models/appointment.model';

type Estado = 'carregando' | 'erro' | 'pronto';

interface Linha {
  chave: string;
  rotulo: string;
  valor: number;
}

@Component({
  selector: 'app-admin-painel',
  standalone: true,
  templateUrl: './admin-painel.component.html',
  styleUrls: ['./admin-painel.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminPainelComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);

  readonly estado = signal<Estado>('carregando');
  readonly painel = signal<Painel | null>(null);

  readonly contas = computed(() => {
    const painel = this.painel();
    if (!painel) return [];
    return [...painel.contas]
      .sort((a, b) => PAPEIS.indexOf(a.role) - PAPEIS.indexOf(b.role))
      .map(conta => ({ ...conta, rotulo: ROTULO_PAPEL_PLURAL[conta.role] }));
  });

  readonly agendamentos = computed<Linha[]>(() => {
    const painel = this.painel();
    if (!painel) return [];
    return STATUS_AGENDAMENTO.map(status => ({ chave: status, rotulo: ROTULO_STATUS_AGENDAMENTO[status], valor: painel.agendamentos_de_hoje_por_status[status] ?? 0 }));
  });

  readonly consultas = computed<Linha[]>(() => {
    const painel = this.painel();
    if (!painel) return [];
    return STATUS_CONSULTA.map(status => ({ chave: status, rotulo: ROTULO_STATUS_CONSULTA[status], valor: painel.consultas_por_status[status] ?? 0 }));
  });

  readonly agendamentosDeHoje = computed(() => this.agendamentos().reduce((total, linha) => total + linha.valor, 0));
  readonly totalDeConsultas = computed(() => this.consultas().reduce((total, linha) => total + linha.valor, 0));

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    this.estado.set('carregando');
    this.adminService
      .painel()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: painel => {
          this.painel.set(painel);
          this.estado.set('pronto');
        },
        error: () => this.estado.set('erro')
      });
  }

  plural(quantidade: number, singular: string, plural: string): string {
    return `${quantidade} ${quantidade === 1 ? singular : plural}`;
  }
}
