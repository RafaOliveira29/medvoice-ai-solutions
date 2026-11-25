import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FaixaDeDiasComponent } from './faixa-de-dias.component';
import { diasDaSemana } from '../../utils/data-local';

describe('FaixaDeDiasComponent', () => {
  let fixture: ComponentFixture<FaixaDeDiasComponent>;
  let faixa: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [FaixaDeDiasComponent] });
    fixture = TestBed.createComponent(FaixaDeDiasComponent);
    fixture.componentRef.setInput('dias', diasDaSemana('2026-11-04'));
    fixture.componentRef.setInput('selecionado', '2026-11-06');
    fixture.componentRef.setInput('hoje', '2026-11-04');
    fixture.componentRef.setInput('contagem', { '2026-11-04': 1, '2026-11-06': 3 });
    fixture.detectChanges();
    faixa = fixture.nativeElement as HTMLElement;
  });

  function dias(): HTMLButtonElement[] {
    return Array.from(faixa.querySelectorAll<HTMLButtonElement>('.faixa__dia'));
  }

  it('mostra os sete dias de segunda a domingo com o dia da semana e o número', () => {
    expect(dias().map(dia => dia.querySelector('.faixa__semana')?.textContent)).toEqual(['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']);
    expect(dias().map(dia => dia.querySelector('.faixa__numero')?.textContent)).toEqual(['02', '03', '04', '05', '06', '07', '08']);
  });

  it('marca o selecionado e o de hoje, e conta os agendamentos de cada dia', () => {
    const [, , quarta, , sexta] = dias();

    expect(sexta.classList).toContain('is-selecionado');
    expect(sexta.getAttribute('aria-pressed')).toBe('true');
    expect(quarta.classList).toContain('is-hoje');
    expect(quarta.getAttribute('aria-pressed')).toBe('false');
    expect(sexta.getAttribute('aria-label')).toBe('sex, 06/11: 3 agendamentos');
    expect(quarta.getAttribute('aria-label')).toBe('qua, 04/11: 1 agendamento');
    expect(dias()[0].querySelector('.faixa__contagem')?.classList).toContain('is-vazia');
  });

  it('avisa o dia escolhido', () => {
    let escolhido: string | undefined;
    fixture.componentInstance.escolher.subscribe(dia => (escolhido = dia));

    dias()[1].click();

    expect(escolhido).toBe('2026-11-03');
  });

  it('sem mínimo, nenhum dia fica desabilitado', () => {
    expect(dias().some(dia => dia.disabled)).toBe(false);
  });

  it('com mínimo, os dias anteriores ficam desabilitados, avisam que já passaram e não são escolhidos', () => {
    fixture.componentRef.setInput('minimo', '2026-11-04');
    fixture.detectChanges();
    let escolhido: string | undefined;
    fixture.componentInstance.escolher.subscribe(dia => (escolhido = dia));

    expect(dias().map(dia => dia.disabled)).toEqual([true, true, false, false, false, false, false]);
    expect(dias()[1].getAttribute('aria-label')).toBe('ter, 03/11: 0 agendamentos: já passou');
    expect(dias()[2].getAttribute('aria-label')).toBe('qua, 04/11: 1 agendamento');

    dias()[1].click();
    expect(escolhido).toBeUndefined();
  });
});
