import { TestBed } from '@angular/core/testing';
import { MarcaComponent } from './marca.component';

describe('MarcaComponent', () => {
  function criar(variante?: 'escura' | 'clara'): HTMLElement {
    const fixture = TestBed.createComponent(MarcaComponent);
    if (variante) fixture.componentRef.setInput('variante', variante);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('escreve o nome em texto, sem imagem, para a fonte da interface valer', () => {
    const marca = criar();

    expect(marca.querySelector('.marca__nome')?.textContent?.trim()).toBe('MedVoice');
    expect(marca.querySelector('img')).toBeNull();
    expect(marca.textContent).not.toMatch(/AI SOLUTIONS/i);
  });

  it('o símbolo é decorativo e fica fora do leitor de tela', () => {
    const simbolo = criar().querySelector('svg')!;

    expect(simbolo.getAttribute('aria-hidden')).toBe('true');
    expect(simbolo.getAttribute('focusable')).toBe('false');
  });

  it('começa na variante escura e troca para a clara quando pedida', () => {
    expect(criar().classList.contains('marca--clara')).toBe(false);
    expect(criar('clara').classList.contains('marca--clara')).toBe(true);
  });
});
