export const PASSOS = [
  { id: 'boas-vindas', titulo: 'Boas-vindas' },
  { id: 'cadastro', titulo: 'Seus dados' },
  { id: 'senha', titulo: 'Sua senha' },
  { id: 'agendar', titulo: 'Sua consulta' }
] as const;

export type PassoDoAcesso = (typeof PASSOS)[number]['id'];

export function indiceDoPasso(id: PassoDoAcesso): number {
  return PASSOS.findIndex(passo => passo.id === id);
}

export function ehPassoDoAcesso(valor: unknown): valor is PassoDoAcesso {
  return PASSOS.some(passo => passo.id === valor);
}
