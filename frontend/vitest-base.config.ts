import { defineConfig } from 'vitest/config';

// Nenhum teste espera tempo real; a folga cobre a máquina disputada (o backend rodando a suíte e as migrações ao mesmo tempo).
export default defineConfig({
  test: {
    testTimeout: 15_000
  }
});
