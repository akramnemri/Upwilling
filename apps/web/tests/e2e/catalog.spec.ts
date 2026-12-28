import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { SEED_TRAINERS, SEED_TRAININGS } from "../../scripts/seed-catalog";
import { localUrl } from "./hosts";

// Task 6.1 (AC-01, AC-02, AC-22), without JavaScript: the catalogue must work with plain links and a GET form.
// Needs the seeded test database, like pages.spec.ts.
const ACADEMY = "upwilling.localhost";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// axe itself is a script: it runs in its own, script-enabled test below.
async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

const cards = (page: Page) => page.getByRole("main").getByRole("heading", { level: 3 });
const titleOf = (slug: string) =>
  SEED_TRAININGS.find((training) => training.slug === slug)?.title ?? "";

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("filter, open a training, then its trainer", async ({ page }) => {
    await page.goto(localUrl(ACADEMY, "/formations"));
    await page.getByLabel("Thème").selectOption("Linux embarqué");
    await page.getByLabel("Niveau").selectOption("Débutant");
    await page.getByRole("button", { name: "Filtrer" }).click();

    await expect(page).toHaveURL(/theme=linux-embarque&niveau=debutant/);
    await expect(page.getByLabel("Thème")).toHaveValue("linux-embarque");
    await expect(cards(page)).toHaveText([titleOf("linux-embarque-bases")]);

    await page.getByRole("link", { name: titleOf("linux-embarque-bases") }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      titleOf("linux-embarque-bases"),
    );
    await expect(page.getByText(/1\s800\s€ HT/)).toBeVisible();
    await expect(page.getByText("[À confirmer par le PO]")).toBeVisible();
    // Reserving needs an account (Task 6.2): no button promises it to a visitor.
    await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);

    await page.getByRole("link", { name: SEED_TRAINERS.camille.name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SEED_TRAINERS.camille.name);
  });

  test("go to the second page and back", async ({ page }) => {
    await page.goto(localUrl(ACADEMY, "/formations"));
    await expect(cards(page)).toHaveCount(9);
    await page.getByRole("link", { name: "Page suivante" }).click();
    await expect(page).toHaveURL(/\?page=2$/);
    await expect(cards(page)).toHaveCount(2);
    await expect(page.getByRole("link", { name: "Page suivante" })).toHaveCount(0);
    await page.getByRole("link", { name: "Page précédente" }).click();
    await expect(page).toHaveURL(/\/formations$/);
  });

  test("no result, a page too far and unknown values each say what to do", async ({ page }) => {
    await page.goto(localUrl(ACADEMY, "/formations?theme=temps-reel&niveau=avance"));
    await expect(page.getByText("Aucune formation ne correspond à ces filtres")).toBeVisible();
    await page.getByRole("link", { name: "Voir toutes les formations" }).click();
    await expect(cards(page)).toHaveCount(9);

    await page.goto(localUrl(ACADEMY, "/formations?page=50"));
    await expect(page.getByText("Cette page du catalogue n’existe pas")).toBeVisible();

    await page.goto(localUrl(ACADEMY, "/formations?theme=inconnu&page=-1"));
    await expect(page.getByText("Adresse incomplète ou modifiée")).toBeVisible();
    await expect(cards(page)).toHaveCount(9);
  });
});

test("clearing the filters in the browser resets the lists", async ({ page }) => {
  await page.goto(localUrl(ACADEMY, "/formations?theme=temps-reel"));
  await page.getByRole("link", { name: "Effacer les filtres" }).click();
  await expect(page).toHaveURL(/\/formations$/);
  await expect(page.getByLabel("Thème")).toHaveValue("");
});

test("drafts answer 404, and so does every catalogue address of the association", async ({
  request,
}) => {
  const refused = [
    localUrl(ACADEMY, "/formations/formation-non-publiee"),
    localUrl(ACADEMY, `/formateurs/${SEED_TRAINERS.dominique.slug}`),
    localUrl("careerboost.localhost", "/formations"),
    localUrl("careerboost.localhost", "/formations/linux-embarque-bases"),
    localUrl("careerboost.localhost", `/formateurs/${SEED_TRAINERS.camille.slug}`),
  ];
  for (const url of refused) {
    expect((await request.get(url)).status(), url).toBe(404);
  }
});

test("no accessibility violation, on a computer and on a phone", async ({ page }) => {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    for (const path of [
      "/formations",
      "/formations?theme=temps-reel&niveau=avance",
      "/formations/linux-embarque-bases",
      `/formateurs/${SEED_TRAINERS.camille.slug}`,
    ]) {
      await page.goto(localUrl(ACADEMY, path));
      await expectNoAxeViolations(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    }
  }
});
