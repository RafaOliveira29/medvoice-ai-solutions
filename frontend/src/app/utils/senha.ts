import { AbstractControl, ValidationErrors } from '@angular/forms';

export const TAMANHO_MINIMO_DA_SENHA = 8;
export const LIMITE_DE_BYTES_DA_SENHA = 72;

// o limite do bcrypt é em bytes UTF-8, não em caracteres: acento e emoji contam mais de um
export function cabeNoLimiteDeBytes(control: AbstractControl<string>): ValidationErrors | null {
  return new TextEncoder().encode(control.value).length > LIMITE_DE_BYTES_DA_SENHA ? { bytes: true } : null;
}

export function senhasIguais(grupo: AbstractControl): ValidationErrors | null {
  const senha: unknown = grupo.get('senha')?.value;
  const confirmacao: unknown = grupo.get('confirmacao')?.value;
  return confirmacao && senha !== confirmacao ? { senhasDiferentes: true } : null;
}
