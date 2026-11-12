import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../services/auth.service';
import { MENSAGEM_SEM_PRONTUARIO, MeService, semProntuario } from '../../services/me.service';
import { MinhaConsulta } from '../../models/me.model';
import { AppointmentService } from '../../services/appointment.service';
import { Appointment, ICONE_STATUS_AGENDAMENTO, ROTULO_STATUS_AGENDAMENTO } from '../../models/appointment.model';
import { StatusAgendamento } from '../../models/enums';
import { ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { dataLocal, diaDaSemanaCurto, diaEMes, diaLocalDe, somarDias } from '../../utils/data-local';
import { SecaoDoLaudo, secoesDoLaudo } from './laudo';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'erro';
type EstadoDasProximas = 'carregando' | 'pronto' | 'erro';

// A rota da agenda aceita até 31 dias por pedido, e o agendamento só vai a 30 dias à frente (AGENDA_DIAS_FUTUROS_MAX).
const DIAS_A_FRENTE = 30;
const STATUS_DAS_PROXIMAS: readonly StatusAgendamento[] = ['agendado', 'confirmado'];

interface ConsultaDoPortal extends MinhaConsulta {
  secoes: SecaoDoLaudo[];
}

@Component({
  selector: 'app-portal',
  standalone: true,
  imports: [DatePipe, RouterLink],
  templateUrl: './portal.component.html',
  styleUrls: ['./portal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PortalComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly me = inject(MeService);
  private readonly agenda = inject(AppointmentService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly usuario = this.auth.usuario;
  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;
  readonly rotuloStatus = ROTULO_STATUS_AGENDAMENTO;
  readonly iconeStatus = ICONE_STATUS_AGENDAMENTO;
  readonly rotuloEspecialidade = ROTULO_ESPECIALIDADE;

  estado = signal<Estado>('carregando');
  consultas = signal<ConsultaDoPortal[]>([]);
  saindo = signal<boolean>(false);
  estadoDasProximas = signal<EstadoDasProximas>('carregando');
  proximas = signal<Appointment[]>([]);

  ngOnInit(): void {
    this.carregar();
    this.carregarProximas();
  }

  rotuloDoDia(agendamento: Appointment): string {
    const dia = diaLocalDe(agendamento.inicio);
    return `${diaDaSemanaCurto(dia)}, ${diaEMes(dia)}`;
  }

  carregarProximas(): void {
    this.estadoDasProximas.set('carregando');
    const hoje = dataLocal(new Date());
    this.agenda.listar({ tipo: 'periodo', inicio: hoje, fim: somarDias(hoje, DIAS_A_FRENTE) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (agendamentos) => {
          const agora = Date.now();
          this.proximas.set(
            agendamentos
              .filter(a => STATUS_DAS_PROXIMAS.includes(a.status) && new Date(a.fim).getTime() > agora)
              .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime())
          );
          this.estadoDasProximas.set('pronto');
        },
        error: () => this.estadoDasProximas.set('erro')
      });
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
