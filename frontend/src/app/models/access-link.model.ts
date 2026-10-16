export type ResultadoDoEnvio = 'enviado' | 'falhou';

export interface LinkDeAcesso {
  email_mascarado: string;
  expira_em: string;
  link: string | null;
  envio: ResultadoDoEnvio;
}
