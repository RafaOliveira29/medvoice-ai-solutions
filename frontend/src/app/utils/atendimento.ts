export const ORIGEM_AGENDA = { origem: 'agenda' } as const;

export const ORIGEM_BUSCA = { origem: 'busca' } as const;

export const ESCREVER_A_MAO = { escrever: 'a-mao' } as const;

export function querEscreverAMao(valor: string | null): boolean {
  return valor === ESCREVER_A_MAO.escrever;
}

export function veioDaAgenda(origem: string | null): boolean {
  return origem === ORIGEM_AGENDA.origem;
}

export function veioDaBusca(origem: string | null): boolean {
  return origem === ORIGEM_BUSCA.origem;
}

// O id vem da URL: sem o regex, '1e3' viraria o agendamento 1000; acima do inteiro seguro, o JS arredonda e o POST sairia com outro id.
export function idDoAgendamento(texto: string | null): number | null {
  if (texto === null || !/^[1-9]\d*$/.test(texto)) return null;
  const id = Number(texto);
  return Number.isSafeInteger(id) ? id : null;
}
