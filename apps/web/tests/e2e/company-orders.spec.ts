import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_PUBLIC, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";

// Company orders (Task 7.1, AC-03) on the seeded test database, where they are closed as everywhere by default. Ordering, paying
// and who gets the last seats are covered by tests/integration/company-orders.test.ts.
const ACADEMY = "upwilling.localhost";
const ORDERS = "/compte/commandes";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

test("nothing offers to order while the academy has not opened it", async ({ page }) => {
  await page.goto(localUrl(ACADEMY, `/formations/${SEED_SESSION_TRAINING}`));
  await expect(page.getByRole("heading", { name: "Prochaines sessions" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Commander pour mon entreprise/ })).toHaveCount(0);
});

test("the order pages ask to log in, then show the person's own orders only", async ({ page }) => {
  for (const path of [ORDERS, `${ORDERS}/1`, `${ORDERS}/nouvelle?session=1`]) {
    await page.goto(localUrl(ACADEMY, path));
    await expect(page).toHaveURL(/\/compte\/connexion$/);
  }
  await page.getByLabel("Adresse e-mail").fill(SEED_PUBLIC.email);
  await page.getByLabel("Mot de passe").fill(SEED_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Me connecter" }).click();
  await expect(page).toHaveURL(/\/compte$/);

  await page.goto(localUrl(ACADEMY, ORDERS));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoAxeViolations(page);
  for (const path of [`${ORDERS}/999999`, `${ORDERS}/abc`, `${ORDERS}/nouvelle?session=999999`]) {
    const response = await page.goto(localUrl(ACADEMY, path));
    expect(response?.status()).toBe(404);
  }
});

test("the association has no order pages", async ({ page }) => {
  for (const path of [ORDERS, `${ORDERS}/1`, `${ORDERS}/nouvelle?session=1`]) {
    const response = await page.goto(localUrl("careerboost.localhost", path));
    expect(response?.status()).toBe(404);
  }
});
