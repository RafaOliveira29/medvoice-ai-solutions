import { Component, ChangeDetectionStrategy, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { NgFor } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, interval } from 'rxjs';
import { AppointmentCardComponent } from '../../components/appointment-card/appointment-card.component';
import { FaixaDeDiasComponent } from '../../components/faixa-de-dias/faixa-de-dias.component';
import { AuthService } from '../../services/auth.service';
import { AppointmentService } from '../../services/appointment.service';
import { DoctorService } from '../../services/doctor.service';
import { MENSAGEM_SEM_PRONTUARIO, semProntuario } from '../../services/me.service';
import { Appointment, StatusPorAcao } from '../../models/appointment.model';
import { Medico, ROTULO_ESPECIALIDADE } from '../../models/doctor.model';
import { Papel, StatusAgendamento } from '../../models/enums';
import { dataLocal, diaDaSemanaCurto, diaEMes, diaLocalDe, diasDaSemana, ehDiaValido, mesmoDiaLocal, somarDias } from '../../utils/data-local';

type Estado = 'carregando' | 'pronto' | 'sem-prontuario' | 'erro';

const TITULO_POR_PAPEL: Record<Papel, string> = {
  medico: 'Agenda',
  recepcionista: 'Agenda geral',
  paciente: 'Meus agendamentos'
};

const CONTAM_NA_FAIXA: readonly StatusAgendamento[] = ['agendado', 'confirmado', 'realizado'];
const RELOGIO_MS = 60_000;

@Component({
  selector: 'app-agenda',
  standalone: true,
  imports: [NgFor, RouterLink, AppointmentCardComponent, FaixaDeDiasComponent],
  templateUrl: './agenda.component.html',
  styleUrls: ['./agenda.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgendaComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly rota = inject(ActivatedRoute);
  private readonly agenda = inject(AppointmentService);
  private readonly medicosService = inject(DoctorService);
  private readonly destroyRef = inject(DestroyRef);
  private carregamento: Subscription | null = null;
  private semanaCarregada: string | null = null;

  readonly papel = this.auth.papel;
  readonly titulo = computed(() => {
    const papel = this.papel();
    return papel === null ? '' : TITULO_POR_PAPEL[papel];
  });
  readonly mensagemSemProntuario = MENSAGEM_SEM_PRONTUARIO;
  readonly rotuloEspecialidade = ROTULO_ESPECIALIDADE;

  agora = signal<Date>(new Date());
  diaSelecionado = signal<string>(this.diaPedido() ?? dataLocal(new Date()));
  medicoId = signal<number | null>(null);
  medicos = signal<Medico[]>([]);
  estado = signal<Estado>('carregando');
  agendamentos = signal<Appointment[]>([]);
  emAndamento = signal<ReadonlySet<number>>(new Set());
  aviso = signal<string>('');

  readonly hoje = computed(() => dataLocal(this.agora()));
  readonly semana = computed(() => diasDaSemana(this.diaSelecionado()));
  readonly rotuloDoDia = computed(() => `${diaDaSemanaCurto(this.diaSelecionado())}, ${diaEMes(this.diaSelecionado())}`);

  readonly contagem = computed(() =>
    this.agendamentos()
      .filter(agendamento => CONTAM_NA_FAIXA.includes(agendamento.status))
      .reduce<Record<string, number>>((porDia, agendamento) => {
        const dia = diaLocalDe(agendamento.inicio);
        porDia[dia] = (porDia[dia] ?? 0) + 1;
        return porDia;
      }, {})
  );

  readonly doDia = computed(() =>
    this.agendamentos()
      .filter(agendamento => mesmoDiaLocal(agendamento.inicio, this.diaSelecionado()))
      .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime())
  );

  ngOnInit(): void {
    interval(RELOGIO_MS)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.agora.set(new Date()));
    if (this.papel() === 'recepcionista') {
      this.medicosService.listar()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: medicos => this.medicos.set(medicos), error: () => this.medicos.set([]) });
    }
    this.carregar();
  }

  carregar(): void {
    const semana = this.semana();
    this.carregamento?.unsubscribe();
    this.estado.set('carregando');
    this.aviso.set('');
    this.carregamento = this.agenda.listar(semana[0], semana[6], this.medicoId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: agendamentos => {
          this.agendamentos.set(agendamentos);
          this.semanaCarregada = semana[0];
          this.estado.set('pronto');
        },
        error: (err: unknown) => {
          this.semanaCarregada = null;
          this.estado.set(this.papel() === 'paciente' && semProntuario(err) ? 'sem-prontuario' : 'erro');
        }
      });
  }

  escolherDia(dia: string): void {
    this.diaSelecionado.set(dia);
    if (this.semana()[0] !== this.semanaCarregada) {
      this.carregar();
    }
  }

  diaAnterior(): void {
    this.escolherDia(somarDias(this.diaSelecionado(), -1));
  }

  proximoDia(): void {
    this.escolherDia(somarDias(this.diaSelecionado(), 1));
  }

  irParaHoje(): void {
    this.escolherDia(this.hoje());
  }

  aoEscolherData(evento: Event): void {
    const valor = (evento.target as HTMLInputElement).value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      this.escolherDia(valor);
    }
  }

  aoEscolherMedico(evento: Event): void {
    const valor = (evento.target as HTMLSelectElement).value;
    this.medicoId.set(valor === '' ? null : Number(valor));
    this.carregar();
  }

  confirmar(agendamento: Appointment): void {
    this.mudarStatus(agendamento, 'confirmado');
  }

  cancelar(agendamento: Appointment): void {
    this.mudarStatus(agendamento, 'cancelado');
  }

  marcarFalta(agendamento: Appointment): void {
    this.mudarStatus(agendamento, 'faltou');
  }

  porId(_indice: number, agendamento: Appointment): number {
    return agendamento.id;
  }

  // O badge muda na hora; se o servidor recusar, o cartão volta ao que era e a recusa aparece acima da lista.
  private mudarStatus(agendamento: Appointment, status: StatusPorAcao): void {
    if (this.emAndamento().has(agendamento.id)) return;
    this.aviso.set('');
    this.substituir({ ...agendamento, status });
    this.marcarEmAndamento(agendamento.id, true);
    this.agenda.mudarStatus(agendamento.id, status)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: atualizado => {
          this.substituir(atualizado);
          this.marcarEmAndamento(agendamento.id, false);
        },
        error: (err: unknown) => {
          this.substituir(agendamento);
          this.marcarEmAndamento(agendamento.id, false);
          this.aviso.set(mensagemDaRecusa(err));
        }
      });
  }

  private diaPedido(): string | null {
    const dia = this.rota.snapshot.queryParamMap.get('dia');
    return ehDiaValido(dia) ? dia : null;
  }

  private substituir(agendamento: Appointment): void {
    this.agendamentos.update(lista => lista.map(atual => (atual.id === agendamento.id ? agendamento : atual)));
  }

  private marcarEmAndamento(id: number, emAndamento: boolean): void {
    this.emAndamento.update(atual => {
      const proximo = new Set(atual);
      if (emAndamento) proximo.add(id);
      else proximo.delete(id);
      return proximo;
    });
  }
}

function mensagemDaRecusa(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const detalhe: unknown = err.error?.detail;
    if (typeof detalhe === 'string') return detalhe;
    if (err.status === 0) return 'Sem conexão com o servidor. Tente novamente.';
  }
  return 'Não foi possível atualizar o agendamento. Tente novamente.';
}
