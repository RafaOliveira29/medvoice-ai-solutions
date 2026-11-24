import { HttpContext, HttpContextToken } from '@angular/common/http';

export const REDIRECIONAR_EM_401 = new HttpContextToken<boolean>(() => true);

export const MOSTRAR_CARREGANDO = new HttpContextToken<boolean>(() => true);

export const TOKEN_DE_ONBOARDING = new HttpContextToken<string | null>(() => null);

// Para chamadas que tratam o 401 sozinhas: a gravação, o laudo e a receita em edição só existem na tela, e navegar os descartaria.
export function semRedirecionarEm401(): HttpContext {
  return new HttpContext().set(REDIRECIONAR_EM_401, false);
}

// Requisição de fundo, que a pessoa não pediu (o acompanhamento do processamento): a barra de carregando piscaria a cada poucos segundos.
export function emSegundoPlano(): HttpContext {
  return new HttpContext().set(MOSTRAR_CARREGANDO, false);
}

export function comTokenDeOnboarding(token: string): HttpContext {
  return new HttpContext().set(TOKEN_DE_ONBOARDING, token);
}
