import { HttpContext, HttpContextToken } from '@angular/common/http';

export const REDIRECIONAR_EM_401 = new HttpContextToken<boolean>(() => true);

export const TOKEN_DE_ONBOARDING = new HttpContextToken<string | null>(() => null);

// Para chamadas que tratam o 401 sozinhas: a gravação, o laudo e a receita em edição só existem na tela, e navegar os descartaria.
export function semRedirecionarEm401(): HttpContext {
  return new HttpContext().set(REDIRECIONAR_EM_401, false);
}

export function comTokenDeOnboarding(token: string): HttpContext {
  return new HttpContext().set(TOKEN_DE_ONBOARDING, token);
}
