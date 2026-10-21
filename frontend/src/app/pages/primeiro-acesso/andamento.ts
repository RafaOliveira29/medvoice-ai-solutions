import { PassoDoAcesso, ehPassoDoAcesso } from './passos';

export interface Andamento {
  access_token: string;
  nome: string;
  email_mascarado: string;
  passo: PassoDoAcesso;
}

const STORAGE_KEY = 'medvoice-onboarding';

export function lerAndamento(): Andamento | null {
  try {
    const guardado = sessionStorage.getItem(STORAGE_KEY);
    if (!guardado) return null;
    const valor: unknown = JSON.parse(guardado);
    return ehAndamento(valor) ? valor : null;
  } catch {
    return null;
  }
}

export function guardarAndamento(andamento: Andamento): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(andamento));
  } catch {
  }
}

export function apagarAndamento(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
  }
}

function ehAndamento(valor: unknown): valor is Andamento {
  if (typeof valor !== 'object' || valor === null) return false;
  const { access_token, nome, email_mascarado, passo } = valor as Record<string, unknown>;
  return typeof access_token === 'string' && typeof nome === 'string' && typeof email_mascarado === 'string' && ehPassoDoAcesso(passo);
}
