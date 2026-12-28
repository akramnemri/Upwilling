import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { SEED_BLOCKS_PAGE_SLUG } from "../../scripts/seed-blocks-page";
import { SEED_REDIRECT } from "../../scripts/seed-data";
import { localUrl } from "./hosts";

// Navigation, legal pages, sitemap, robots and redirects as a visitor meets them (Task 5.2). The rules themselves are
// covered by unit and integration tests.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const HOSTS = ["upwilling.localhost", "careerboost.localhost"] as const;
const COMMON_TEMPLATES = ["/mentions-legales", "/confidentialite", "/cookies"];
// The academy's regulatory pages (Task 6.4, AC-15).
const ACADEMY_TEMPLATES = [
  "/conditions-generales-de-vente",
  "/accessibilite-handicap",
  "/indicateurs-de-resultats",
];
const TEMPLATES = {
  "upwilling.localhost": [...COMMON_TEMPLATES, ...ACADEMY_TEMPLATES],
  "careerboost.localhost": COMMON_TEMPLATES,
} as const;

for (const host of HOSTS) {
  test.describe(host, () => {
    test("every link of the header and footer opens a page", async ({ page, request }) => {
      await page.goto(localUrl(host, `/${SEED_BLOCKS_PAGE_SLUG}`));
      const hrefs = await page
        .locator("header a[href^='/'], footer a[href^='/']")
        .evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href") ?? ""))]);
      expect(hrefs).toEqual(expect.arrayContaining(["/", "/actualites"]));
      const legalLinks = page
        .getByRole("contentinfo")
        .getByRole("navigation", { name: "Informations légales" })
        .getByRole("link");
      expect(
        await legalLinks.evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
      ).toEqual(TEMPLATES[host]);
      for (const href of hrefs) {
        expect((await request.get(localUrl(host, href))).status(), href).toBe(200);
      }
    });

    test("a legal page not written yet shows its gaps, without accessibility problems", async ({
      page,
    }) => {
      for (const path of TEMPLATES[host]) {
        const response = await page.goto(localUrl(host, path));
        expect(response?.status(), path).toBe(200);
        const main = page.getByRole("main");
        await expect(main.getByText("Page en cours de rédaction")).toBeVisible();
        await expect(main.getByText("[À compléter").first()).toBeVisible();
        const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
      }
    });

    test("the sitemap lists this site's pages, robots.txt stays open and silent", async ({
      request,
    }) => {
      const sitemap = await request.get(localUrl(host, "/sitemap.xml"));
      expect(sitemap.headers()["content-type"]).toContain("xml");
      const body = await sitemap.text();
      expect(body).toContain(`<loc>${localUrl(host, `/${SEED_BLOCKS_PAGE_SLUG}`)}</loc>`);
      expect(body).not.toContain(HOSTS.find((other) => other !== host) ?? "");
      for (const path of TEMPLATES[host]) {
        expect(body).not.toContain(path);
      }

      // Outside production: noindex on every response, robots.txt included, and no sitemap announced.
      const robots = await request.get(localUrl(host, "/robots.txt"));
      expect(robots.headers()["x-robots-tag"]).toBe("noindex, nofollow");
      expect(await robots.text()).not.toMatch(/sitemap|disallow/i);
    });

    test("a page has one canonical address and a sharing image", async ({ page, request }) => {
      await page.goto(localUrl(host, `/${SEED_BLOCKS_PAGE_SLUG}?utm_source=test`));
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        localUrl(host, `/${SEED_BLOCKS_PAGE_SLUG}`),
      );
      const image = await page.locator('meta[property="og:image"]').getAttribute("content");
      expect((await request.get(image ?? "")).headers()["content-type"]).toContain("image/");
    });
  });
}

test("the association has none of the academy's regulatory pages", async ({ request }) => {
  for (const path of ACADEMY_TEMPLATES) {
    const response = await request.get(localUrl("careerboost.localhost", path));
    expect(response.status(), path).toBe(404);
  }
});

test("an old address leads to the new one, on its own site only", async ({ request }) => {
  const at = (host: string, path: string) => request.get(localUrl(host, path), { maxRedirects: 0 });
  const moved = await at("careerboost.localhost", SEED_REDIRECT.from);
  expect(moved.status()).toBe(308);
  expect(moved.headers()["location"]).toBe(SEED_REDIRECT.to);
  expect((await at("upwilling.localhost", SEED_REDIRECT.from)).status()).toBe(404);
  expect((await at("careerboost.localhost", "/ancien/inconnu")).status()).toBe(404);
});
