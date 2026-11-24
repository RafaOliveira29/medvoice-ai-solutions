import { Injectable, computed, signal } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class CarregandoService {
  private readonly emAndamento = signal(0);

  readonly ativo = computed(() => this.emAndamento() > 0);

  comecar(): void {
    this.emAndamento.update(quantidade => quantidade + 1);
  }

  terminar(): void {
    this.emAndamento.update(quantidade => Math.max(0, quantidade - 1));
  }
}
