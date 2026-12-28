import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { SEED_PUBLIC, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";

// Membership (Task 5.5; CB-02, CB-03) on the seeded test database, where joining is closed as everywhere by default.
// Joining, paying and what a payment gives are covered by tests/integration/membership.test.ts.
const ASSOCIATION = "careerboost.localhost";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

test("joining is closed until the association opens it", async ({ page }) => {
  await page.goto(localUrl(ASSOCIATION, "/adhesion"));
  await expect(page.getByRole("heading", { name: "Adhérer à l’association" })).toBeVisible();
  await expect(page.getByText(/Les adhésions en ligne sont momentanément fermées/)).toBeVisible();
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expectNoAxeViolations(page);
  const sitemap = await page.request.get(localUrl(ASSOCIATION, "/sitemap.xml"));
  expect(await sitemap.text()).not.toContain("/adhesion");
});

test("the academy has no membership pages", async ({ page }) => {
  for (const path of ["/adhesion", "/compte/adhesion"]) {
    const response = await page.goto(localUrl("upwilling.localhost", path));
    expect(response?.status()).toBe(404);
  }
});

test("the account shows its membership, to its owner only", async ({ page }) => {
  await page.goto(localUrl(ASSOCIATION, "/compte/adhesion"));
  await expect(page).toHaveURL(/\/compte\/connexion$/);
  await page.getByLabel("Adresse e-mail").fill(SEED_PUBLIC.email);
  await page.getByLabel("Mot de passe").fill(SEED_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Me connecter" }).click();
  await expect(page).toHaveURL(/\/compte$/);
  await page.getByRole("link", { name: "Mon adhésion" }).click();
  await expect(page.getByText("Vous n’avez pas encore d’adhésion.")).toBeVisible();
  await expectNoAxeViolations(page);
});
