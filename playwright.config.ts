import { defineConfig, devices } from "@playwright/test";

// Chromium seul, retries en CI, base minimale — ce dépôt n'a vocation qu'au "200 serveur" (voir e2e/smoke-200.spec.ts) et à
// la porte d'authentification (e2e/auth-gate.spec.ts), rien de plus.
//
// PLAYWRIGHT_BASE_URL cible un environnement déjà déployé au lieu de
// localhost. Quand elle est définie, `webServer` est omis entièrement — pas
// seulement neutralisé via reuseExistingServer — pour que Playwright ne
// démarre jamais un `npm run start` local que rien ne cible, et ne masque
// jamais un vrai échec réseau derrière son timeout de démarrage de 60s.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  ...(process.env.PLAYWRIGHT_BASE_URL
    ? {}
    : {
        webServer: {
          command: "npm run start",
          url: "http://localhost:3000",
          // JAMAIS de reprise d'un serveur déjà lancé (même raisonnement que
          // sur le dépôt maître) : avec reuseExistingServer à true hors CI,
          // un `next start` résiduel d'un rebuild précédent — ou d'un autre
          // dépôt de la famille écoutant le même port — serait réutilisé en
          // silence et la suite testerait un ancien build sans le savoir.
          reuseExistingServer: false,
          timeout: 60_000,
          stdout: "ignore",
          stderr: "pipe",
        },
      }),
});
