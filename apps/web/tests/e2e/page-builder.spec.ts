import AxeBuilder from "@axe-core/playwright";
import { type APIRequestContext, expect } from "@playwright/test";

import { SEED_BLOCKS_PAGE_SLUG, SEED_BLOCKS_PAGES } from "../../scripts/seed-blocks-page";
import { SEED_IMAGE_ALT, SEED_STAFF, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";
import { test } from "./test";

// The page builder (Task 5.1) on the seeded test database: a page made of every block, and who may preview a draft.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SITES = ["upwilling", "careerboost"] as const;
const ADMIN = "admin.localhost";

for (const site of SITES) {
  test.describe(`${site}: page built from blocks`, () => {
    const url = localUrl(`${site}.localhost`, `/${SEED_BLOCKS_PAGE_SLUG}`);

    test("desktop: one h1, its image, its metadata, no axe violation", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      const response = await page.goto(url);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        SEED_BLOCKS_PAGES[site].heroTitle,
      );

      // The file comes from the site's own address (core route rules).
      const image = page.getByRole("img", { name: SEED_IMAGE_ALT });
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBeGreaterThan(0);

      await expect(page).toHaveTitle(SEED_BLOCKS_PAGES[site].seoTitle);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute(
        "content",
        SEED_BLOCKS_PAGES[site].seoDescription,
      );
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        "content",
        new RegExp(`^${localUrl(`${site}.localhost`, "/api/media/file/")}`),
      );

      const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
    });

    test("phone: no horizontal scroll", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(url);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    });
  });
}

/** Logs in on the admin host as a site's staff: the session cookie stays in `request`, the token is returned. */
async function logIn(request: APIRequestContext, site: (typeof SITES)[number]): Promise<string> {
  const response = await request.post(localUrl(ADMIN, "/api/users/login"), {
    data: { email: SEED_STAFF[site].email, password: SEED_STAFF_PASSWORD },
  });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

test("a draft is previewed by its site's staff on the admin host, and by nobody else", async ({
  browser,
}) => {
  const [author, colleague, visitor] = await Promise.all([
    browser.newContext(),
    browser.newContext(),
    browser.newContext(),
  ]);
  const token = await logIn(author.request, "careerboost");
  await logIn(colleague.request, "upwilling");
  const headers = { Authorization: `JWT ${token}` };

  const sites = await author.request.get(localUrl(ADMIN, "/api/tenants"), { headers });
  const [tenant] = ((await sites.json()) as { docs: { id: number }[] }).docs;
  const slug = `brouillon-${Date.now()}`;
  const created = await author.request.post(localUrl(ADMIN, "/api/pages?draft=true"), {
    headers,
    data: {
      title: "Brouillon secret",
      slug,
      tenant: tenant?.id,
      layout: [{ blockType: "hero", title: "Bloc secret", lead: "Pas encore publié." }],
    },
  });
  expect(created.status()).toBe(201);
  const { id } = ((await created.json()) as { doc: { id: number } }).doc;
  const preview = `/apercu/${id}`;

  const page = await author.newPage();
  expect((await page.goto(localUrl(ADMIN, preview)))?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bloc secret");
  await expect(page.locator("html")).toHaveAttribute("data-brand", "careerboost");

  const refused = [
    [visitor, localUrl(ADMIN, preview)],
    [colleague, localUrl(ADMIN, preview)],
    // The sites never render a draft, whoever asks.
    [author, localUrl("careerboost.localhost", preview)],
    [author, localUrl("careerboost.localhost", `/${slug}`)],
    [visitor, localUrl("careerboost.localhost", `/${slug}`)],
  ] as const;
  for (const [context, address] of refused) {
    // A real navigation: Payload reads the session cookie as it would for a person.
    const tab = await context.newPage();
    const response = await tab.goto(address);
    expect(response?.status(), address).toBe(404);
    expect(await tab.content(), address).not.toContain("secret");
  }

  await Promise.all([author.close(), colleague.close(), visitor.close()]);
});

test("the home page stays « under construction » and /accueil unknown until one is published", async ({
  page,
}) => {
  await page.goto(localUrl("upwilling.localhost"));
  await expect(page.getByText("Site en construction")).toBeVisible();
  const response = await page.goto(localUrl("upwilling.localhost", "/accueil"));
  expect(response?.status()).toBe(404);
});
