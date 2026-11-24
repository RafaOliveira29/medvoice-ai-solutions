export function mensagemDeBloqueio(retryAfter: string | null): string {
  return `Conta temporariamente bloqueada. Tente novamente em ${tempoDeEspera(retryAfter)}.`;
}

function tempoDeEspera(retryAfter: string | null): string {
  const segundos = Number(retryAfter);
  if (retryAfter === null || !Number.isFinite(segundos) || segundos <= 0) {
    return 'alguns minutos';
  }
  return `${Math.max(1, Math.ceil(segundos / 60))} min`;
}
