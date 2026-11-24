import { TestBed } from '@angular/core/testing';
import { CarregandoService } from './carregando.service';

describe('CarregandoService', () => {
  it('fica ativo enquanto houver ao menos uma requisição e nunca conta abaixo de zero', () => {
    const carregando = TestBed.inject(CarregandoService);
    expect(carregando.ativo()).toBe(false);

    carregando.comecar();
    carregando.comecar();
    carregando.terminar();
    expect(carregando.ativo()).toBe(true);

    carregando.terminar();
    carregando.terminar();
    expect(carregando.ativo()).toBe(false);

    carregando.comecar();
    expect(carregando.ativo()).toBe(true);
  });
});
