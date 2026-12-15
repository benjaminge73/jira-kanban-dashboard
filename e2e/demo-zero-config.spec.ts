import { test, expect } from "@playwright/test"

/**
 * L'invariant que ce dépôt doit garder vrai (CLAUDE.md) : sans AUCUNE variable
 * d'environnement, l'app tourne en mode démo et affiche de vraies données
 * (générées), jamais une page vide ni une erreur. La CI lance cette spec sans
 * `env:` métier, exprès : c'est la preuve exécutable de la promesse.
 *
 * Vérifie, sur chaque page : le titre (rendu serveur, donc pas une page
 * d'erreur), au moins une squad de démo visible, et le badge « Données de démo »
 * — s'il disait « live » sans JIRA_*, c'est que la bascule de mode est cassée.
 */

test.skip(!!process.env.APP_PASSWORD, "APP_PASSWORD défini : les pages exigent une session")

const ROUTES = [
    { path: "/dashboard", heading: "Flux" },
    { path: "/quality", heading: "Qualité" },
]

test.describe("@smoke mode démo — zéro configuration", () => {
    for (const { path, heading } of ROUTES) {
        test(`${path} affiche les données de démo`, async ({ page }) => {
            await page.goto(path)
            await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible()
            await expect(page.getByText("Données de démo").first()).toBeVisible()
            await expect(page.getByText(/Squad Checkout|^CHK$/).first()).toBeVisible()
        })
    }
})
