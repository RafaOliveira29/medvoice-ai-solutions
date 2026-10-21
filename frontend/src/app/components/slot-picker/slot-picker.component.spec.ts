import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SlotPickerComponent } from './slot-picker.component';
import { HorarioLivre } from '../../models/doctor.model';

function horario(hora: number, minuto: number): HorarioLivre {
  return {
    inicio: new Date(2026, 10, 6, hora, minuto).toISOString(),
    fim: new Date(2026, 10, 6, hora, minuto + 30).toISOString()
  };
}

const HORARIOS = [horario(9, 0), horario(9, 30), horario(14, 30)];

describe('SlotPickerComponent', () => {
  let fixture: ComponentFixture<SlotPickerComponent>;
  let tela: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [SlotPickerComponent] });
    fixture = TestBed.createComponent(SlotPickerComponent);
    tela = fixture.nativeElement as HTMLElement;
  });

  function montar(horarios: HorarioLivre[], selecionado: string | null = null, desabilitado = false): HTMLButtonElement[] {
    fixture.componentRef.setInput('horarios', horarios);
    fixture.componentRef.setInput('selecionado', selecionado);
    fixture.componentRef.setInput('desabilitado', desabilitado);
    fixture.detectChanges();
    return Array.from(tela.querySelectorAll<HTMLButtonElement>('.horarios__chip'));
  }

  it('mostra um chip por horário livre, com a hora local do início', () => {
    expect(montar(HORARIOS).map(chip => chip.textContent?.trim())).toEqual(['09:00', '09:30', '14:30']);
  });

  it('marca o horário selecionado', () => {
    const chips = montar(HORARIOS, HORARIOS[1].inicio);

    expect(chips.map(chip => chip.classList.contains('is-selecionado'))).toEqual([false, true, false]);
    expect(chips[1].getAttribute('aria-pressed')).toBe('true');
  });

  it('avisa o início escolhido, exatamente como veio do servidor', () => {
    let escolhido: string | undefined;
    fixture.componentInstance.escolher.subscribe(inicio => (escolhido = inicio));

    montar(HORARIOS)[2].click();

    expect(escolhido).toBe(HORARIOS[2].inicio);
  });

  it('durante o envio, os chips ficam desabilitados', () => {
    expect(montar(HORARIOS, null, true).every(chip => chip.disabled)).toBe(true);
  });

  it('sem horários, diz que o dia não tem horário livre', () => {
    montar([]);

    expect(tela.querySelector('.horarios__vazio')?.textContent).toBe('Nenhum horário livre neste dia.');
    expect(tela.querySelector('.horarios')).toBeNull();
  });
});
