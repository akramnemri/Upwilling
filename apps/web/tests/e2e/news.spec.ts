import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { SEED_FEATURED_NEWS, SEED_HIGHLIGHTED_NEWS } from "../../scripts/seed-news";
import { localUrl } from "./hosts";

// News pages (Task 5.3, CB-05) on the seeded test database. Access rights, drafts and cache refresh are covered by
// tests/integration/news.test.ts.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const ASSOCIATION = "careerboost.localhost";
const ACADEMY = "upwilling.localhost";

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations).toEqual([]);
}

test("the list shows the featured article first and is read page by page", async ({ page }) => {
  await page.goto(localUrl(ASSOCIATION, "/actualites"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Actualités");
  const firstCard = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading") })
    .first();
  await expect(firstCard).toContainText(SEED_FEATURED_NEWS.title);
  await expect(firstCard).toContainText("À la une");
  await expectAccessible(page);

  await page.getByRole("link", { name: "Page suivante" }).click();
  await expect(page).toHaveURL(localUrl(ASSOCIATION, "/actualites?page=2"));
  await expect(page.getByText("Page 2 sur 2", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Page suivante" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: SEED_FEATURED_NEWS.title })).toHaveCount(0);
});

test("an article opens from the list, with its date and its text", async ({ page }) => {
  await page.goto(localUrl(ASSOCIATION, "/actualites"));
  await page.getByRole("link", { name: SEED_FEATURED_NEWS.title }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(SEED_FEATURED_NEWS.title);
  await expect(page.getByText("5 septembre 2026")).toBeVisible();
  await expect(page.getByText(/^Texte de démonstration/)).toBeVisible();
  await expectAccessible(page);
});

for (const [host, own, other, otherHost] of [
  [ACADEMY, SEED_HIGHLIGHTED_NEWS.upwilling, SEED_HIGHLIGHTED_NEWS.careerboost, ASSOCIATION],
  [ASSOCIATION, SEED_HIGHLIGHTED_NEWS.careerboost, SEED_HIGHLIGHTED_NEWS.upwilling, ACADEMY],
] as const) {
  test(`${host}: the other site's chosen article is a link to that site`, async ({ page }) => {
    await page.goto(localUrl(host, "/actualites"));
    const section = page.getByRole("region", { name: /^Sur le site/ });
    // The port is the dev server's default: a local site has no configured address (core `otherSiteUrl`).
    await expect(section.getByRole("link", { name: other.title })).toHaveAttribute(
      "href",
      `http://${otherHost}:3000/actualites/${other.slug}`,
    );
    await expect(section.getByRole("link", { name: own.title })).toHaveCount(0);
    // Its image is served by this site, and really loads.
    const image = section.locator("img");
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBe(1200);
    await expectAccessible(page);
  });
}

test("an article is in its own site's sitemap, with one address and its image for sharing", async ({
  page,
  request,
}) => {
  const path = `/actualites/${SEED_HIGHLIGHTED_NEWS.careerboost.slug}`;
  const sitemapOf = async (host: string) =>
    (await request.get(localUrl(host, "/sitemap.xml"))).text();
  expect(await sitemapOf(ASSOCIATION)).toContain(`<loc>${localUrl(ASSOCIATION, path)}</loc>`);
  expect(await sitemapOf(ACADEMY)).not.toContain(path);

  await page.goto(localUrl(ASSOCIATION, `${path}?utm_source=test`));
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    localUrl(ASSOCIATION, path),
  );
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /1200x630/);
});

test("unknown pages and the other site's articles answer 404", async ({ request }) => {
  for (const [host, path] of [
    [ASSOCIATION, "/actualites?page=99"],
    [ASSOCIATION, "/actualites?page=abc"],
    [ASSOCIATION, "/actualites/inconnue"],
    [ACADEMY, `/actualites/${SEED_HIGHLIGHTED_NEWS.careerboost.slug}`],
    ["admin.localhost", "/actualites"],
  ] as const) {
    const response = await request.get(localUrl(host, path), { maxRedirects: 0 });
    expect(response.status(), `${host}${path}`).toBe(404);
  }
});
