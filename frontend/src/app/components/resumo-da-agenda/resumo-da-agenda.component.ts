import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { ICONE_STATUS_AGENDAMENTO, ORDEM_DO_RESUMO, ResumoDaAgenda } from '../../models/appointment.model';
import { StatusAgendamento } from '../../models/enums';
import { AppointmentService } from '../../services/appointment.service';

type Estado = 'carregando' | 'erro' | 'pronto';

interface ContadorNaTela {
  status: StatusAgendamento;
  rotulo: string;
  quantidade: number;
  icone: string;
  descricao: string;
}

@Component({
  selector: 'app-resumo-da-agenda',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './resumo-da-agenda.component.html',
  styleUrls: ['./resumo-da-agenda.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResumoDaAgendaComponent implements OnInit {
  readonly pacienteId = input.required<number>();

  private readonly agenda = inject(AppointmentService);
  private readonly destroyRef = inject(DestroyRef);
  private pedido?: Subscription;

  readonly estado = signal<Estado>('carregando');
  private readonly resumo = signal<ResumoDaAgenda | null>(null);

  readonly contadores = computed<ContadorNaTela[]>(() => {
    const resumo = this.resumo();
    if (resumo === null) return [];
    return ORDEM_DO_RESUMO.map(contador => {
      const quantidade = resumo[contador.status] ?? 0;
      return {
        status: contador.status,
        rotulo: contador.rotulo,
        quantidade,
        icone: ICONE_STATUS_AGENDAMENTO[contador.status],
        descricao: `${quantidade} ${quantidade === 1 ? contador.singular : contador.plural}: abrir na agenda`
      };
    });
  });

  ngOnInit(): void {
    this.carregar();
  }

  carregar(): void {
    this.pedido?.unsubscribe();
    this.estado.set('carregando');
    this.pedido = this.agenda
      .resumo(this.pacienteId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: resumo => {
          this.resumo.set(resumo);
          this.estado.set('pronto');
        },
        error: () => this.estado.set('erro')
      });
  }
}
