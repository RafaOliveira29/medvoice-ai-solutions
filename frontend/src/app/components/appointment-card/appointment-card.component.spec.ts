import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppointmentCardComponent } from './appointment-card.component';
import { Appointment } from '../../models/appointment.model';
import { Papel, StatusAgendamento } from '../../models/enums';

const AGORA = new Date(2026, 10, 6, 10, 0);

function agendamento(mudancas: Partial<Appointment> = {}): Appointment {
  return {
    id: 12,
    inicio: new Date(2026, 10, 6, 14, 30).toISOString(),
    fim: new Date(2026, 10, 6, 15, 0).toISOString(),
    status: 'agendado',
    origem: 'paciente',
    medico_id: 3,
    medico_nome: 'Dra. Helena Martins',
    medico_especialidade: 'clinica_geral', medico_especialidade_nome: 'Clínica Geral',
    paciente_id: 9,
    paciente_nome: 'Ana Souza',
    consultation_id: null,
    ...mudancas
  };
}

function emDias(dias: number, hora: number, minuto = 0): string {
  return new Date(2026, 10, 6 + dias, hora, minuto).toISOString();
}

describe('AppointmentCardComponent', () => {
  let fixture: ComponentFixture<AppointmentCardComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AppointmentCardComponent], providers: [provideRouter([])] });
    fixture = TestBed.createComponent(AppointmentCardComponent);
  });

  function montar(papel: Papel, dados: Appointment = agendamento(), agora: Date = AGORA, ocupado = false): HTMLElement {
    fixture.componentRef.setInput('agendamento', dados);
    fixture.componentRef.setInput('papel', papel);
    fixture.componentRef.setInput('agora', agora);
    fixture.componentRef.setInput('ocupado', ocupado);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function acoes(cartao: HTMLElement): string[] {
    return Array.from(cartao.querySelectorAll<HTMLElement>('.agendamento__acoes a, .agendamento__acoes button')).map(acao => acao.textContent?.trim() ?? '');
  }

  function acao(cartao: HTMLElement, texto: string): HTMLButtonElement | HTMLAnchorElement {
    return Array.from(cartao.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>('.agendamento__acoes a, .agendamento__acoes button')).find(
      elemento => elemento.textContent?.trim() === texto
    )!;
  }

  it('mostra o horário, o status e a origem', () => {
    const cartao = montar('recepcionista');

    expect(cartao.querySelector('.agendamento__horario')?.textContent).toContain('14:30 – 15:00');
    expect(cartao.querySelector('.status-badge')?.textContent?.trim()).toBe('Agendado');
    expect(cartao.querySelector('.agendamento')?.classList).toContain('agendado');
    expect(cartao.querySelector('.agendamento__origem')?.textContent?.trim()).toBe('Agendado pelo paciente');
  });

  it.each([
    ['medico', true, false],
    ['recepcionista', true, true],
    ['paciente', false, true]
  ] as const)('o %s vê o paciente (%s) e o médico com a especialidade (%s)', (papel, vePaciente, veMedico) => {
    const cartao = montar(papel);

    expect(cartao.querySelector('.agendamento__paciente')?.textContent?.trim() ?? null).toBe(vePaciente ? 'Ana Souza' : null);
    expect(cartao.querySelector('.agendamento__medico')?.textContent?.replace(/\s+/g, ' ').trim() ?? null).toBe(
      veMedico ? 'Dra. Helena Martins · Clínica Geral' : null
    );
  });

  it('para o médico, o nome do paciente leva ao perfil dele', () => {
    const cartao = montar('medico');
    const link = cartao.querySelector<HTMLAnchorElement>('.agendamento__paciente a');

    expect(link?.textContent?.trim()).toBe('Ana Souza');
    expect(link?.getAttribute('href')).toBe('/patients/9');
    expect(acoes(cartao)).toEqual(['Atender']);
  });

  it('a recepção vê o nome do paciente como texto, sem link para o perfil', () => {
    const cartao = montar('recepcionista');

    expect(cartao.querySelector('.agendamento__paciente')?.textContent?.trim()).toBe('Ana Souza');
    expect(cartao.querySelector('.agendamento__pessoas a')).toBeNull();
  });

  it('o paciente não vê link nenhum para perfil', () => {
    const cartao = montar('paciente');

    expect(cartao.querySelector('.agendamento__pessoas a')).toBeNull();
  });

  it('nome de paciente vazio aparece como traço e especialidade vazia some', () => {
    const cartao = montar('recepcionista', agendamento({ paciente_nome: null, medico_especialidade: null, medico_especialidade_nome: null }));

    expect(cartao.querySelector('.agendamento__paciente')?.textContent?.trim()).toBe('—');
    expect(cartao.querySelector('.agendamento__medico span')).toBeNull();
  });

  describe('médico', () => {
    it.each(['agendado', 'confirmado'] as const)('atende o %s de hoje, levando o id do agendamento à gravação', status => {
      const cartao = montar('medico', agendamento({ status }));

      expect(acoes(cartao)).toEqual(['Atender']);
      expect(acao(cartao, 'Atender').getAttribute('href')).toBe('/patients/9/consultations/new?appointment_id=12');
    });

    it.each(['agendado', 'confirmado'] as const)('não reagenda o %s, nem hoje nem em outro dia', status => {
      expect(acoes(montar('medico', agendamento({ status })))).toEqual(['Atender']);
      expect(acoes(montar('medico', agendamento({ status, inicio: emDias(1, 14, 30), fim: emDias(1, 15) })))).toEqual([]);
    });

    it.each([
      ['amanhã', 1],
      ['ontem', -1]
    ])('não atende o agendamento de %s', (_quando, dias) => {
      const cartao = montar('medico', agendamento({ inicio: emDias(dias, 14, 30), fim: emDias(dias, 15) }));

      expect(acoes(cartao)).toEqual([]);
    });

    it('vê o laudo do realizado com consulta', () => {
      const cartao = montar('medico', agendamento({ status: 'realizado', consultation_id: 40 }));

      expect(acoes(cartao)).toEqual(['Ver laudo']);
      expect(acao(cartao, 'Ver laudo').getAttribute('href')).toBe('/patients/9/consultations/40/report?origem=agenda');
    });

    it('realizado cuja consulta foi apagada fica só com o status, sem link', () => {
      const cartao = montar('medico', agendamento({ status: 'realizado', consultation_id: null }));

      expect(cartao.querySelector('.agendamento__acoes')).toBeNull();
      expect(cartao.querySelector('.status-badge')?.textContent?.trim()).toBe('Realizado');
    });
  });

  describe('recepcionista', () => {
    it('no agendado confirma, reagenda, cancela e só marca falta depois do fim do horário', () => {
      const cartao = montar('recepcionista');

      expect(acoes(cartao)).toEqual(['Confirmar presença', 'Marcar falta', 'Reagendar', 'Cancelar']);
      expect((acao(cartao, 'Marcar falta') as HTMLButtonElement).disabled).toBe(true);
      expect(acao(cartao, 'Marcar falta').getAttribute('title')).toBe('Disponível depois do fim do horário');

      const depoisDoFim = montar('recepcionista', agendamento(), new Date(2026, 10, 6, 15, 1));
      expect((acao(depoisDoFim, 'Marcar falta') as HTMLButtonElement).disabled).toBe(false);
      expect(acao(depoisDoFim, 'Marcar falta').getAttribute('title')).toBeNull();
    });

    it('no instante exato do fim o Marcar falta ainda fica desabilitado, como o servidor exige', () => {
      const noFim = montar('recepcionista', agendamento(), new Date(2026, 10, 6, 15, 0));

      expect((acao(noFim, 'Marcar falta') as HTMLButtonElement).disabled).toBe(true);
    });

    it('no confirmado reagenda e cancela: quem fez check-in não falta', () => {
      expect(acoes(montar('recepcionista', agendamento({ status: 'confirmado' })))).toEqual(['Reagendar', 'Cancelar']);
    });

    it('Reagendar leva à página do reagendamento deste agendamento', () => {
      const cartao = montar('recepcionista');

      expect(acao(cartao, 'Reagendar').tagName).toBe('A');
      expect(acao(cartao, 'Reagendar').getAttribute('href')).toBe('/agenda/12/reagendar');
    });

    it.each(['agendado', 'confirmado'] as const)('o %s some do Reagendar no fim do horário e depois dele', status => {
      const quase = montar('recepcionista', agendamento({ status }), new Date(2026, 10, 6, 14, 59, 59));
      expect(acoes(quase)).toContain('Reagendar');

      for (const agora of [new Date(2026, 10, 6, 15, 0), new Date(2026, 10, 6, 15, 1)]) {
        expect(acoes(montar('recepcionista', agendamento({ status }), agora))).not.toContain('Reagendar');
      }
    });

    it('o agendamento em andamento ainda pode ser reagendado até o fim', () => {
      expect(acoes(montar('recepcionista', agendamento(), new Date(2026, 10, 6, 14, 45)))).toContain('Reagendar');
    });

    it.each(['realizado', 'cancelado', 'faltou'] as StatusAgendamento[])('o %s não reagenda', status => {
      expect(acoes(montar('recepcionista', agendamento({ status, consultation_id: status === 'realizado' ? 40 : null })))).not.toContain(
        'Reagendar'
      );
    });

    it('avisa o confirmar e o marcar falta', () => {
      let confirmou = 0;
      let faltas = 0;
      fixture.componentInstance.confirmar.subscribe(() => confirmou++);
      fixture.componentInstance.marcarFalta.subscribe(() => faltas++);
      const cartao = montar('recepcionista', agendamento(), new Date(2026, 10, 6, 16, 0));

      acao(cartao, 'Confirmar presença').click();
      acao(cartao, 'Marcar falta').click();

      expect([confirmou, faltas]).toEqual([1, 1]);
    });

    it('com uma ação em curso, os botões ficam desabilitados', () => {
      const cartao = montar('recepcionista', agendamento(), new Date(2026, 10, 6, 16, 0), true);

      expect(Array.from(cartao.querySelectorAll<HTMLButtonElement>('.agendamento__acoes button')).every(botao => botao.disabled)).toBe(true);
    });
  });

  describe('paciente', () => {
    it('cancela o próprio agendamento futuro, sem reagendar', () => {
      expect(acoes(montar('paciente'))).toEqual(['Cancelar']);
      expect(acoes(montar('paciente', agendamento({ status: 'confirmado' })))).not.toContain('Reagendar');
    });

    it.each([
      ['confirmado', agendamento({ status: 'confirmado' })],
      ['que já começou', agendamento({ inicio: emDias(0, 9, 30), fim: emDias(0, 10, 0) })]
    ])('não cancela o %s', (_caso, dados) => {
      expect(montar('paciente', dados).querySelector('.agendamento__acoes')).toBeNull();
    });
  });

  it.each(['cancelado', 'faltou'] as StatusAgendamento[])('%s fica esmaecido e sem ações para todos', status => {
    for (const papel of ['medico', 'recepcionista', 'paciente'] as const) {
      const cartao = montar(papel, agendamento({ status }));

      expect(cartao.querySelector('.agendamento')?.classList).toContain('is-encerrado');
      expect(cartao.querySelector('.agendamento__acoes')).toBeNull();
    }
  });

  it('Cancelar pergunta antes, e só o "Sim" avisa o cancelamento', () => {
    let cancelou = 0;
    fixture.componentInstance.cancelar.subscribe(() => cancelou++);
    const cartao = montar('recepcionista');

    acao(cartao, 'Cancelar').click();
    fixture.detectChanges();
    expect(cartao.querySelector('.agendamento__pergunta span')?.textContent).toBe('Cancelar este agendamento?');
    expect(acoes(cartao)).not.toContain('Reagendar');

    acao(cartao, 'Não').click();
    fixture.detectChanges();
    expect(cartao.querySelector('.agendamento__pergunta')).toBeNull();
    expect(cancelou).toBe(0);

    acao(cartao, 'Cancelar').click();
    fixture.detectChanges();
    acao(cartao, 'Sim, cancelar').click();
    fixture.detectChanges();

    expect(cancelou).toBe(1);
    expect(cartao.querySelector('.agendamento__pergunta')).toBeNull();
  });
});
