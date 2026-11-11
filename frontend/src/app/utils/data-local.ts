// O dia da agenda é o do relógio local da clínica: toISOString() daria o dia em UTC, que em São Paulo vira o seguinte depois das 21 h.
export function dataLocal(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

export function ehDiaValido(texto: string | null): texto is string {
  return texto !== null && /^\d{4}-\d{2}-\d{2}$/.test(texto) && dataLocal(deDataLocal(texto)) === texto;
}

export function deDataLocal(dia: string): Date {
  const [ano, mes, diaDoMes] = dia.split('-').map(Number);
  return new Date(ano, mes - 1, diaDoMes);
}

export function somarDias(dia: string, dias: number): string {
  const data = deDataLocal(dia);
  return dataLocal(new Date(data.getFullYear(), data.getMonth(), data.getDate() + dias));
}

export function diasDaSemana(dia: string): string[] {
  const desdeSegunda = (deDataLocal(dia).getDay() + 6) % 7;
  const segunda = somarDias(dia, -desdeSegunda);
  return Array.from({ length: 7 }, (_, indice) => somarDias(segunda, indice));
}

const DIAS_DA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const;

export function diaDaSemanaCurto(dia: string): string {
  return DIAS_DA_SEMANA[deDataLocal(dia).getDay()];
}

export function diaEMes(dia: string): string {
  const [, mes, diaDoMes] = dia.split('-');
  return `${diaDoMes}/${mes}`;
}

export function intervaloDaSemana(dia: string): string {
  const dias = diasDaSemana(dia);
  return `${diaEMes(dias[0])} a ${diaEMes(dias[6])}`;
}

export function diaLocalDe(instante: string): string {
  return dataLocal(new Date(instante));
}

export function mesmoDiaLocal(instante: string, dia: string): boolean {
  return diaLocalDe(instante) === dia;
}
