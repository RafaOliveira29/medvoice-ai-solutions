import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ConfirmacaoModalComponent, LinhaDoResumo } from './confirmacao-modal.component';

const LINHAS: LinhaDoResumo[] = [
  { rotulo: 'Paciente', valor: 'Ana Souza' },
  { rotulo: 'Horário', valor: '14:30' }
];

describe('ConfirmacaoModalComponent', () => {
  let fixture: ComponentFixture<ConfirmacaoModalComponent>;
  let tela: HTMLElement;
  let avisos: string[];

  async function montar(ocupado = false): Promise<void> {
    TestBed.configureTestingModule({ imports: [ConfirmacaoModalComponent] });
    fixture = TestBed.createComponent(ConfirmacaoModalComponent);
    fixture.componentRef.setInput('titulo', 'Confirme o agendamento');
    fixture.componentRef.setInput('linhas', LINHAS);
    fixture.componentRef.setInput('rotuloConfirmar', 'Agendar');
    fixture.componentRef.setInput('rotuloCancelar', 'Voltar e alterar');
    fixture.componentRef.setInput('rotuloOcupado', 'Agendando...');
    fixture.componentRef.setInput('ocupado', ocupado);
    tela = fixture.nativeElement as HTMLElement;
    avisos = [];
    fixture.componentInstance.confirmar.subscribe(() => avisos.push('confirmar'));
    fixture.componentInstance.cancelar.subscribe(() => avisos.push('cancelar'));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function botoes(): HTMLButtonElement[] {
    return Array.from(tela.querySelectorAll<HTMLButtonElement>('.modal-actions button'));
  }

  function esc(): void {
    tela.querySelector('.modal-overlay')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }

  it('é um diálogo rotulado pelo título, com as linhas do resumo e o foco no cancelar', async () => {
    await montar();
    const dialogo = tela.querySelector('[role="dialog"]')!;

    expect(dialogo.getAttribute('aria-modal')).toBe('true');
    expect(tela.querySelector(`#${dialogo.getAttribute('aria-labelledby')}`)?.textContent).toBe('Confirme o agendamento');
    expect(Array.from(tela.querySelectorAll('.confirmacao__linha')).map(linha => [linha.querySelector('dt')?.textContent, linha.querySelector('dd')?.textContent])).toEqual([
      ['Paciente', 'Ana Souza'],
      ['Horário', '14:30']
    ]);
    expect(botoes().map(botao => botao.textContent?.trim())).toEqual(['Voltar e alterar', 'Agendar']);
    expect(document.activeElement).toBe(botoes()[0]);
  });

  it('cada botão avisa o seu, e o Esc cancela', async () => {
    await montar();

    botoes()[1].click();
    botoes()[0].click();
    esc();

    expect(avisos).toEqual(['confirmar', 'cancelar', 'cancelar']);
  });

  it('ocupado, os dois botões travam, o confirmar diz o que está fazendo e o Esc não fecha', async () => {
    await montar(true);

    expect(botoes().map(botao => botao.disabled)).toEqual([true, true]);
    expect(botoes()[1].textContent?.trim()).toBe('Agendando...');
    esc();
    expect(avisos).toEqual([]);
  });
});
