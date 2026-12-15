import { test, expect, type Page } from "@playwright/test"

/**
 * Vérifie que la porte d'authentification est bien FERMÉE en l'absence de
 * cookie de session (`km_session`) : les routes protégées redirigent vers
 * /login et ne rendent aucune donnée client (aucune clé de ticket Jira dans
 * le HTML servi).
 *
 * ⚠️ C'est la raison d'être du fichier : quand le mot de passe manque en prod,
 * l'app échoue OUVERTE. `src/lib/auth.ts::expectedToken()` fait
 *     `const pw = process.env.APP_PASSWORD; if (!pw) return null`, et
 *     `src/proxy.ts` laisse alors passer TOUTE requête dès que `expected`
 *     est `null` (`if (!expected) return NextResponse.next()`) — l'authentification
 *     est purement DÉSACTIVÉE et toutes les routes deviennent publiques
 *     (échec ouvert).
 *
 * Autrement dit : un APP_PASSWORD oublié sur un déploiement (variable Vercel
 * non recopiée, typo dans le nom, etc.) ne casse RIEN de visible — l'app
 * démarre, les pages s'affichent, aucune erreur nulle part. Elle ouvre juste
 * l'app en grand, en silence, avec les tickets Jira dedans. Cette spec
 * est la seule chose qui l'attraperait : exécutée contre un déploiement réel
 * (via PLAYWRIGHT_BASE_URL) sans jamais poser de cookie, elle exige un
 * redirect vers /login et zéro donnée dans le HTML — si APP_PASSWORD a
 * disparu côté serveur, `expected` vaut `null`, le redirect n'a plus lieu, et
 * c'est CE test qui passe au rouge (pas un crash, pas un log, juste ce test).
 */

const PROTECTED_ROUTES = ["/dashboard", "/quality"]

// Motif de clé de ticket Jira (projet JIRA_PROJECT_KEY, "DEMO" en mode démo,
// ex. "DEMO-1234") : ne doit apparaître sur aucune page servie à un visiteur
// non authentifié.
const TICKET_KEY_PATTERN = new RegExp(`\\b${process.env.JIRA_PROJECT_KEY ?? "DEMO"}-\\d+\\b`)

async function assertNoLeak(page: Page) {
    const html = await page.content()
    expect(html, "la page ne doit pas contenir de clé de ticket Jira").not.toMatch(TICKET_KEY_PATTERN)
}

test.describe("@smoke porte d'authentification", () => {
    // Sans APP_PASSWORD, l'app est ouverte par conception (mode démo, dev local) :
    // il n'y a pas de porte à tester. Contre un déploiement (PLAYWRIGHT_BASE_URL),
    // on teste toujours — c'est là qu'un mot de passe oublié coûte cher.
    test.skip(!process.env.APP_PASSWORD && !process.env.PLAYWRIGHT_BASE_URL, "APP_PASSWORD non défini : app ouverte")

    for (const route of PROTECTED_ROUTES) {
        test(`${route} sans cookie redirige vers /login`, async ({ page }) => {
            await page.goto(route)
            // proxy.ts redirige vers "/login" avec un paramètre ?next=<route> —
            // on n'attend que sur le pathname, pas l'URL complète.
            await page.waitForURL((url) => url.pathname === "/login")
            await expect(page.locator("#password")).toBeVisible()
            await assertNoLeak(page)
        })
    }
})
