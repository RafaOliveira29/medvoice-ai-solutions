import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AgendaSemanaComponent } from './agenda-semana.component';
import { Appointment } from '../../models/appointment.model';
import { StatusAgendamento } from '../../models/enums';
import { diasDaSemana } from '../../utils/data-local';

function agendamento(id: number, dia: number, hora: number, status: StatusAgendamento): Appointment {
  return {
    id,
    inicio: new Date(2026, 10, dia, hora, 0).toISOString(),
    fim: new Date(2026, 10, dia, hora, 30).toISOString(),
    status,
    origem: 'recepcao',
    medico_id: 3,
    medico_nome: 'Dra. Helena Martins',
    medico_especialidade: 'clinica_geral', medico_especialidade_nome: 'Clínica Geral',
    paciente_id: id,
    paciente_nome: `Paciente ${id}`,
    consultation_id: null
  };
}

describe('AgendaSemanaComponent', () => {
  let fixture: ComponentFixture<AgendaSemanaComponent>;
  let tela: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AgendaSemanaComponent] });
    fixture = TestBed.createComponent(AgendaSemanaComponent);
    fixture.componentRef.setInput('dias', diasDaSemana('2026-11-04'));
    fixture.componentRef.setInput('hoje', '2026-11-04');
    fixture.componentRef.setInput('agendamentos', [
      agendamento(1, 4, 14, 'agendado'),
      agendamento(2, 4, 9, 'confirmado'),
      agendamento(3, 4, 11, 'cancelado'),
      agendamento(4, 6, 10, 'faltou'),
      agendamento(5, 2, 8, 'realizado')
    ]);
    fixture.detectChanges();
    tela = fixture.nativeElement as HTMLElement;
  });

  function dias(): HTMLElement[] {
    return Array.from(tela.querySelectorAll<HTMLElement>('.semana__dia'));
  }

  function textos(elemento: HTMLElement, seletor: string): string[] {
    return Array.from(elemento.querySelectorAll(seletor)).map(item => item.textContent?.trim() ?? '');
  }

  it('mostra os sete dias, de segunda a domingo, contando só o que ocupa ou aconteceu', () => {
    expect(dias().map(dia => dia.querySelector('.semana__titulo')?.textContent)).toEqual([
      'seg, 02/11',
      'ter, 03/11',
      'qua, 04/11',
      'qui, 05/11',
      'sex, 06/11',
      'sáb, 07/11',
      'dom, 08/11'
    ]);
    expect(dias().map(dia => dia.querySelector('.semana__quantidade')?.textContent)).toEqual([
      '1 agendamento',
      '0 agendamentos',
      '2 agendamentos',
      '0 agendamentos',
      '0 agendamentos',
      '0 agendamentos',
      '0 agendamentos'
    ]);
  });

  it('lista todos os agendamentos do dia em ordem de horário, cancelado e falta inclusive, com o status em texto e ícone', () => {
    const quarta = dias()[2];

    expect(textos(quarta, '.semana__hora')).toEqual(['09:00', '11:00', '14:00']);
    expect(textos(quarta, '.semana__pessoa')).toEqual(['Paciente 2', 'Paciente 3', 'Paciente 1']);
    expect(textos(quarta, '.semana__status')).toEqual(['Confirmado', 'Cancelado', 'Agendado']);
    expect(quarta.querySelectorAll('.semana__status svg[aria-hidden="true"]')).toHaveLength(3);
    expect(textos(dias()[4], '.semana__status')).toEqual(['Faltou']);
    expect(dias()[1].querySelector('.semana__itens')).toBeNull();
  });

  it('para o paciente, cada item mostra com quem é a consulta, e o nome que vier vazio vira um traço', () => {
    fixture.componentRef.setInput('pessoa', 'medico');
    fixture.componentRef.setInput('agendamentos', [
      { ...agendamento(1, 4, 14, 'agendado'), medico_nome: 'Dr. Paulo Lima' },
      { ...agendamento(2, 4, 9, 'confirmado'), medico_nome: '' },
      agendamento(3, 4, 11, 'cancelado')
    ]);
    fixture.detectChanges();
    const quarta = dias()[2];

    expect(textos(quarta, '.semana__pessoa')).toEqual(['—', 'Dra. Helena Martins', 'Dr. Paulo Lima']);
    expect(quarta.querySelector('.semana__pessoa')?.getAttribute('title')).toBe('—');
  });

  it('para a equipe, o paciente sem nome também vira um traço', () => {
    fixture.componentRef.setInput('agendamentos', [{ ...agendamento(1, 4, 14, 'agendado'), paciente_nome: null }]);
    fixture.detectChanges();

    expect(textos(dias()[2], '.semana__pessoa')).toEqual(['—']);
    expect(dias()[2].querySelector('.semana__medico')).toBeNull();
  });

  it('com o comMedico, cada item mostra também o médico, e o nome que vier vazio vira um traço', () => {
    fixture.componentRef.setInput('comMedico', true);
    fixture.componentRef.setInput('agendamentos', [
      { ...agendamento(1, 4, 9, 'agendado'), medico_nome: 'Dr. Paulo Lima' },
      { ...agendamento(2, 4, 10, 'confirmado'), medico_nome: '' },
      agendamento(3, 4, 11, 'cancelado')
    ]);
    fixture.detectChanges();
    const quarta = dias()[2];

    expect(textos(quarta, '.semana__pessoa')).toEqual(['Paciente 1', 'Paciente 2', 'Paciente 3']);
    expect(textos(quarta, '.semana__medico')).toEqual(['Dr. Paulo Lima', '—', 'Dra. Helena Martins']);
    expect(quarta.querySelector('.semana__medico')?.getAttribute('title')).toBe('Dr. Paulo Lima');

    fixture.componentRef.setInput('comMedico', false);
    fixture.detectChanges();
    expect(quarta.querySelector('.semana__medico')).toBeNull();
  });

  it('marca o dia de hoje e tocar num dia avisa qual foi', () => {
    const escolhidos: string[] = [];
    fixture.componentInstance.escolher.subscribe(dia => escolhidos.push(dia));
    const botoes = Array.from(tela.querySelectorAll<HTMLButtonElement>('.semana__abrir'));

    expect(botoes.map(botao => botao.getAttribute('aria-current'))).toEqual([null, null, 'date', null, null, null, null]);
    expect(botoes[2].getAttribute('aria-label')).toBe('qua, 04/11: 2 agendamentos. Ver os agendamentos do dia');

    botoes[4].click();

    expect(escolhidos).toEqual(['2026-11-06']);
  });

  it('marca o dia escolhido, sem confundir com o de hoje', () => {
    const botoes = (): HTMLButtonElement[] => Array.from(tela.querySelectorAll<HTMLButtonElement>('.semana__abrir'));

    expect(botoes().map(botao => botao.getAttribute('aria-pressed'))).toEqual(Array(7).fill('false'));
    fixture.componentRef.setInput('selecionado', '2026-11-06');
    fixture.detectChanges();

    expect(botoes().map(botao => botao.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'false', 'true', 'false', 'false']);
    expect(dias().map(dia => dia.classList.contains('is-selecionado'))).toEqual([false, false, false, false, true, false, false]);
    expect(dias()[2].classList.contains('is-hoje')).toBe(true);
  });
});
