import { defineConfig, devices } from "@playwright/test";

/**
 * E2E no navegador (celular): envio → confirmação → resultado, por plugin, e estados de erro.
 * Roda com LLM_PROVIDER=none (sem rede, determinístico) e LLM_ENV=test (com a declaração obrigatória).
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 180_000,
  expect: { timeout: 120_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3100", trace: "off" },
  projects: [{ name: "celular", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: "npx next dev -p 3100",
    url: "http://localhost:3100",
    timeout: 180_000,
    reuseExistingServer: false,
    env: { LLM_PROVIDER: "none", LLM_ENV: "test", LLM_PROVIDER_TIER: "free", NEXT_TELEMETRY_DISABLED: "1" },
  },
});
