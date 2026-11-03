// O id vem da URL: sem o regex, '1e3' viraria o agendamento 1000; acima do inteiro seguro, o JS arredonda e o POST sairia com outro id.
export function idDoAgendamento(texto: string | null): number | null {
  if (texto === null || !/^[1-9]\d*$/.test(texto)) return null;
  const id = Number(texto);
  return Number.isSafeInteger(id) ? id : null;
}
