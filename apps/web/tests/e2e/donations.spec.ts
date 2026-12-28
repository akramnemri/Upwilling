import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { localUrl } from "./hosts";

// Donations (Task 5.6, CB-04) on the seeded test database, where they are closed as everywhere by default. Giving, paying and
// erasing are covered by tests/integration/donations.test.ts.
const ASSOCIATION = "careerboost.localhost";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

test("donations are closed until the association opens them", async ({ page }) => {
  await page.goto(localUrl(ASSOCIATION, "/don"));
  await expect(page.getByRole("heading", { name: "Faire un don" })).toBeVisible();
  await expect(page.getByText(/Les dons en ligne sont momentanément fermés/)).toBeVisible();
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expectNoAxeViolations(page);
  const sitemap = await page.request.get(localUrl(ASSOCIATION, "/sitemap.xml"));
  expect(await sitemap.text()).not.toContain("/don<");
});

test("the page donors come back to thanks them and proves nothing", async ({ page }) => {
  await page.goto(localUrl(ASSOCIATION, "/don/merci"));
  await expect(page.getByRole("heading", { name: "Merci" })).toBeVisible();
  await expect(page.getByText(/ni une preuve de paiement, ni un reçu/)).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await expectNoAxeViolations(page);
});

test("the academy has no donation pages", async ({ page }) => {
  for (const path of ["/don", "/don/merci"]) {
    const response = await page.goto(localUrl("upwilling.localhost", path));
    expect(response?.status()).toBe(404);
  }
});
