import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AgendaMesComponent } from './agenda-mes.component';
import { Appointment } from '../../models/appointment.model';
import { StatusAgendamento } from '../../models/enums';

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

const NOVEMBRO: Appointment[] = [
  agendamento(1, 4, 9, 'agendado'),
  agendamento(2, 4, 10, 'confirmado'),
  agendamento(3, 4, 11, 'confirmado'),
  agendamento(4, 4, 14, 'cancelado'),
  agendamento(5, 11, 9, 'realizado'),
  agendamento(6, 20, 9, 'faltou')
];

describe('AgendaMesComponent', () => {
  let fixture: ComponentFixture<AgendaMesComponent>;
  let tela: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AgendaMesComponent] });
    fixture = TestBed.createComponent(AgendaMesComponent);
    fixture.componentRef.setInput('dia', '2026-11-11');
    fixture.componentRef.setInput('hoje', '2026-11-11');
    fixture.componentRef.setInput('agendamentos', NOVEMBRO);
    fixture.detectChanges();
    tela = fixture.nativeElement as HTMLElement;
  });

  function textos(elemento: Element, seletor: string): string[] {
    return Array.from(elemento.querySelectorAll(seletor)).map(item => item.textContent?.replace(/\s+/g, ' ').trim() ?? '');
  }

  function diasDaGrade(): HTMLButtonElement[] {
    return Array.from(tela.querySelectorAll<HTMLButtonElement>('.mes__grade .mes__dia'));
  }

  it('a grade vai de segunda a domingo, com os dias de fora do mês apagados e sem toque', () => {
    const celulas = Array.from(tela.querySelectorAll('.mes__celula'));

    expect(textos(tela, '.mes__cabecalho span')).toEqual(['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']);
    expect(celulas).toHaveLength(42);
    expect(celulas.filter(celula => celula.classList.contains('is-fora'))).toHaveLength(12);
    expect(celulas[0].querySelector('button')).toBeNull();
    expect(celulas[0].textContent?.trim()).toBe('26');
    expect(diasDaGrade()).toHaveLength(30);
    expect(textos(tela, '.mes__legenda li')).toEqual(['Agendado', 'Confirmado', 'Realizado']);
  });

  it('cada dia conta por status, com ícone e texto, só o que ocupa ou aconteceu', () => {
    const quarta = diasDaGrade()[3];

    expect(textos(quarta, '.mes__quantidade')).toEqual(['1', '2']);
    expect(textos(quarta, '.mes__rotulo')).toEqual(['agendado', 'confirmados']);
    expect(quarta.querySelectorAll('.mes__contagem svg[aria-hidden="true"]')).toHaveLength(2);
    expect(quarta.getAttribute('aria-label')).toBe('qua, 04/11: 3 agendamentos (1 agendado, 2 confirmados). Ver os agendamentos do dia');
    expect(diasDaGrade()[19].querySelector('.mes__contagem')).toBeNull();
    expect(diasDaGrade()[19].getAttribute('aria-label')).toBe('sex, 20/11: 0 agendamentos. Ver os agendamentos do dia');
  });

  it('marca o dia de hoje e tocar num dia avisa qual foi', () => {
    const escolhidos: string[] = [];
    fixture.componentInstance.escolher.subscribe(dia => escolhidos.push(dia));

    expect(diasDaGrade().map(dia => dia.getAttribute('aria-current')).filter(Boolean)).toEqual(['date']);
    expect(diasDaGrade()[10].getAttribute('aria-current')).toBe('date');

    diasDaGrade()[19].click();

    expect(escolhidos).toEqual(['2026-11-20']);
  });

  it('a lista do celular traz só os dias com agendamento, com a contagem por extenso', () => {
    const escolhidos: string[] = [];
    fixture.componentInstance.escolher.subscribe(dia => escolhidos.push(dia));
    const linhas = Array.from(tela.querySelectorAll<HTMLButtonElement>('.mes__lista .mes__linha'));

    expect(linhas.map(linha => linha.querySelector('.mes__titulo')?.textContent)).toEqual(['qua, 04/11', 'qua, 11/11']);
    expect(textos(linhas[0], '.mes__contagem')).toEqual(['1 agendado', '2 confirmados']);
    expect(textos(linhas[1], '.mes__contagem')).toEqual(['1 realizado']);
    expect(linhas[1].getAttribute('aria-current')).toBe('date');

    linhas[0].click();

    expect(escolhidos).toEqual(['2026-11-04']);
  });

  it('marca o dia escolhido na grade e na lista do celular', () => {
    fixture.componentRef.setInput('selecionado', '2026-11-04');
    fixture.detectChanges();
    const linhas = Array.from(tela.querySelectorAll<HTMLButtonElement>('.mes__lista .mes__linha'));

    expect(diasDaGrade().filter(dia => dia.getAttribute('aria-pressed') === 'true').map(dia => dia.querySelector('.mes__numero')?.textContent)).toEqual(['4']);
    expect(tela.querySelectorAll('.mes__celula.is-selecionado')).toHaveLength(1);
    expect(linhas.map(linha => linha.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    expect(linhas[0].classList.contains('is-selecionado')).toBe(true);
  });

  it('dia de fora do mês nunca fica marcado, mesmo escolhido', () => {
    fixture.componentRef.setInput('selecionado', '2026-10-26');
    fixture.detectChanges();

    expect(tela.querySelectorAll('.is-selecionado')).toHaveLength(0);
  });

  it('mês sem nada que conte diz que não há agendamento, pelo nome do mês', () => {
    fixture.componentRef.setInput('agendamentos', [agendamento(7, 9, 9, 'cancelado')]);
    fixture.detectChanges();

    expect(tela.querySelector('.mes__lista')).toBeNull();
    expect(tela.querySelector('.mes__vazio')?.textContent?.trim()).toBe('Nenhum agendamento em novembro.');
  });
});
