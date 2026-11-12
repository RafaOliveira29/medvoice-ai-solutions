import { HttpErrorResponse } from '@angular/common/http';

// o 422 da API traz uma lista de erros com o caminho do campo em "loc" (sem o valor enviado): só o nome do campo interessa à tela
export function camposRecusados(err: HttpErrorResponse): string[] {
  const corpo: unknown = err.error;
  if (typeof corpo !== 'object' || corpo === null || !('detail' in corpo) || !Array.isArray(corpo.detail)) return [];
  const campos = corpo.detail.flatMap((erro: unknown) => {
    if (typeof erro !== 'object' || erro === null || !('loc' in erro) || !Array.isArray(erro.loc)) return [];
    const ultimo: unknown = erro.loc[erro.loc.length - 1];
    return typeof ultimo === 'string' ? [ultimo] : [];
  });
  return [...new Set(campos)];
}
