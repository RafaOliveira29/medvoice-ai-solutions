import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CalendarioDoMesComponent } from './calendario-do-mes.component';

describe('CalendarioDoMesComponent', () => {
  let fixture: ComponentFixture<CalendarioDoMesComponent>;
  let calendario: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [CalendarioDoMesComponent] });
    fixture = TestBed.createComponent(CalendarioDoMesComponent);
    fixture.componentRef.setInput('mes', '2026-11-20');
    fixture.componentRef.setInput('selecionado', '2026-11-12');
    fixture.componentRef.setInput('hoje', '2026-11-10');
    fixture.detectChanges();
    calendario = fixture.nativeElement as HTMLElement;
  });

  function dias(): HTMLButtonElement[] {
    return Array.from(calendario.querySelectorAll<HTMLButtonElement>('.calendario__dia'));
  }

  function dia(numero: number): HTMLButtonElement {
    return dias()[numero - 1];
  }

  it('monta o mês de segunda a domingo, com as casas de fora do mês vazias', () => {
    expect(Array.from(calendario.querySelectorAll('.calendario__semana span')).map(nome => nome.textContent)).toEqual(['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']);
    const casas = Array.from(calendario.querySelector('.calendario__grade')!.children);
    expect(casas).toHaveLength(42);
    expect(casas.slice(0, 7).map(casa => casa.textContent?.trim())).toEqual(['', '', '', '', '', '', '1']);
    expect(casas[35].textContent?.trim()).toBe('30');
    expect(casas.slice(36).every(casa => casa.classList.contains('calendario__vazio'))).toBe(true);
    expect(dias()).toHaveLength(30);
    expect(dias()[29].textContent?.trim()).toBe('30');
    expect(calendario.querySelector('.calendario__grade')?.getAttribute('aria-label')).toBe('Dias de novembro de 2026');
  });

  it('marca o escolhido e o de hoje, e avisa o dia tocado', () => {
    let escolhido: string | undefined;
    fixture.componentInstance.escolher.subscribe(valor => (escolhido = valor));

    expect(dia(12).getAttribute('aria-pressed')).toBe('true');
    expect(dia(12).classList).toContain('is-selecionado');
    expect(dia(10).getAttribute('aria-current')).toBe('date');
    expect(dia(10).getAttribute('aria-pressed')).toBe('false');
    expect(dia(11).hasAttribute('aria-current')).toBe(false);
    expect(dia(12).getAttribute('aria-label')).toBe('qui, 12/11');

    dia(3).click();
    expect(escolhido).toBe('2026-11-03');
    expect(dias().some(botao => botao.disabled)).toBe(false);
  });

  it('com mínimo, os dias anteriores ficam desabilitados, avisam que já passaram e não são escolhidos', () => {
    fixture.componentRef.setInput('minimo', '2026-11-10');
    fixture.detectChanges();
    let escolhido: string | undefined;
    fixture.componentInstance.escolher.subscribe(valor => (escolhido = valor));

    expect(dias().filter(botao => botao.disabled).map(botao => botao.textContent?.trim())).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(dia(9).getAttribute('aria-label')).toBe('seg, 09/11: já passou');
    expect(dia(10).disabled).toBe(false);
    expect(dia(10).getAttribute('aria-label')).toBe('ter, 10/11');

    dia(9).click();
    expect(escolhido).toBeUndefined();
  });

  it('o mês que começa na segunda não tem casa vazia no começo', () => {
    fixture.componentRef.setInput('mes', '2027-02-01');
    fixture.detectChanges();

    const casas = Array.from(calendario.querySelector('.calendario__grade')!.children);
    expect(casas).toHaveLength(28);
    expect(casas[0].textContent?.trim()).toBe('1');
    expect(calendario.querySelector('.calendario__vazio')).toBeNull();
  });
});
