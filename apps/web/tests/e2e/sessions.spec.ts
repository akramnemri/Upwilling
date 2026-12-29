import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_PUBLIC, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";
import { test } from "./test";

// Sessions and reservations (Task 6.2; AC-05, AC-06) on the seeded test database. Who gets the last seat, the waitlist
// and the emails are covered by tests/integration/sessions.test.ts.
const ACADEMY = "upwilling.localhost";
const TRAINING = `/formations/${SEED_SESSION_TRAINING}`;
const RESERVATIONS = "/compte/reservations";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

test("a visitor sees the sessions and is asked to log in", async ({ page }) => {
  await page.goto(localUrl(ACADEMY, TRAINING));
  await expect(page.getByRole("heading", { name: "Prochaines sessions" })).toBeVisible();
  await expect(page.getByText("Lieu : Paris 12e (démonstration)")).toBeVisible();
  // A session being prepared stays invisible.
  await expect(page.getByText("Session non publiée (démonstration)")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expectNoAxeViolations(page);

  await page.goto(localUrl(ACADEMY, RESERVATIONS));
  await expect(page).toHaveURL(/\/compte\/connexion$/);
});

test("the association has no reservations page", async ({ page }) => {
  const response = await page.goto(localUrl("careerboost.localhost", RESERVATIONS));
  expect(response?.status()).toBe(404);
});

test("reserve a seat, find it in the account, cancel it", async ({ page }) => {
  await page.goto(localUrl(ACADEMY, "/compte/connexion"));
  await page.getByLabel("Adresse e-mail").fill(SEED_PUBLIC.email);
  await page.getByLabel("Mot de passe").fill(SEED_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Me connecter" }).click();
  await expect(page).toHaveURL(/\/compte$/);

  await page.goto(localUrl(ACADEMY, TRAINING));
  await page
    .getByRole("button", { name: /^Réserver une place/ })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`${RESERVATIONS}$`));
  await expect(page.getByText("En attente de paiement", { exact: true })).toBeVisible();
  await expect(page.getByText(/Place gardée jusqu’au .* \(heure de Paris\)/)).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: /^Annuler ma réservation/ }).click();
  await expect(page.getByText("Annulée", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Annuler ma réservation/ })).toHaveCount(0);
});
