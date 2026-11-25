import { inject } from '@angular/core';
import { Location } from '@angular/common';
import { Router } from '@angular/router';

export const ESTADO_DO_AGENDAR = 'medvoiceAgendar';

export interface EstadoDoAgendar {
  agendado: number | null;
  voltarPara: string | null;
}

// O destino do Voltar vem do histórico do navegador: só um endereço da própria agenda é aceito, nunca um externo.
const ENDERECO_DA_AGENDA = /^\/agenda(\?[^#\s]*)?$/;

export function lerEstadoDoAgendar(estado: unknown): EstadoDoAgendar {
  const bruto = typeof estado === 'object' && estado !== null ? (estado as Record<string, unknown>)[ESTADO_DO_AGENDAR] : null;
  if (typeof bruto !== 'object' || bruto === null) return { agendado: null, voltarPara: null };
  const { agendado, voltarPara } = bruto as Record<string, unknown>;
  return {
    agendado: typeof agendado === 'number' && Number.isInteger(agendado) && agendado > 0 ? agendado : null,
    voltarPara: typeof voltarPara === 'string' && ENDERECO_DA_AGENDA.test(voltarPara) ? voltarPara : null
  };
}

// Durante a navegação o histórico ainda guarda o estado da tela anterior; depois dela (F5, voltar), só o histórico tem o estado.
export function estadoDaChegada(): EstadoDoAgendar {
  const navegacao = inject(Router).currentNavigation();
  return lerEstadoDoAgendar(navegacao?.extras.state ?? inject(Location).getState());
}
