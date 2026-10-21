export type ResultadoDoEnvio = 'enviado' | 'falhou' | 'console';

export interface LinkDeAcesso {
  email_mascarado: string;
  expira_em: string;
  link: string | null;
  envio: ResultadoDoEnvio;
}
