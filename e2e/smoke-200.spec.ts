import { test, expect } from "@playwright/test"

/**
 * "200 serveur" : le minimum qui empêche une PR (Dependabot ou autre) de merger
 * sur une app qui ne démarre plus. Sans variable JIRA_* (cas de la CI), les
 * pages tournent en mode démo et rendent leurs graphiques ; avec APP_PASSWORD
 * et sans cookie, le middleware (`src/proxy.ts`) redirige vers /login avant
 * que la page ne s'exécute. Dans les deux cas la chaîne middleware → page ne
 * doit renvoyer ni 500 ni la page d'erreur Next. Le contenu du mode démo est
 * vérifié par e2e/demo-zero-config.spec.ts.
 */

const ROUTES = ["/login", "/dashboard", "/quality"]

test.describe("@smoke 200 serveur", () => {
  for (const route of ROUTES) {
    test(`${route} répond 200 sans erreur serveur`, async ({ page }) => {
      const response = await page.goto(route)
      expect(response, `pas de réponse pour ${route}`).not.toBeNull()
      expect(response!.status(), `${route} a répondu ${response!.status()}`).toBe(200)

      // Filet supplémentaire : Next.js peut répondre 200 tout en rendant sa
      // page d'erreur générique (error.tsx) après un throw pendant le render
      // — ça arriverait ici sur /dashboard ou /quality si `force-dynamic`
      // tentait quand même un rendu (régression du middleware, par exemple).
      const html = await page.content()
      expect(html, `${route} a rendu la page d'erreur Next`).not.toContain(
        "Application error: a client-side exception has occurred",
      )
    })
  }
})
