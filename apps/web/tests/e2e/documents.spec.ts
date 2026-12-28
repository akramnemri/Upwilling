import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { SEED_BUREAU_PAGE } from "../../scripts/seed-bureau-page";
import { SEED_DOCUMENTS, SEED_PRIVATE_DOCUMENT_TITLE } from "../../scripts/seed-documents";
import { localUrl } from "./hosts";

// Official documents and the bureau page (Task 5.7; CB-08, CB-01) on the seeded test database. Access by role, changes
// and file checks are covered by tests/integration/documents.test.ts.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const ASSOCIATION = "careerboost.localhost";
const ACADEMY = "upwilling.localhost";
const ADMIN = "admin.localhost";

test("the list shows the public documents with their details, and they download", async ({
  page,
  request,
}) => {
  const response = await page.goto(localUrl(ASSOCIATION, "/documents"));
  expect(response?.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Documents officiels");
  await expect(page.getByText(SEED_PRIVATE_DOCUMENT_TITLE)).toHaveCount(0);

  const statutes = page.getByRole("region", { name: "Statuts et règlement" });
  const link = statutes.getByRole("link", { name: `${SEED_DOCUMENTS[0].title} (PDF, 1 Ko)` });
  await expect(link).toBeVisible();
  await expect(statutes.getByText("15 janvier 2026")).toBeVisible();
  // The lists start on the same left edge as the page's title.
  const leftOf = async (level: 1 | 2) =>
    (await page.getByRole("main").getByRole("heading", { level }).first().boundingBox())?.x;
  expect(await leftOf(2)).toBe(await leftOf(1));

  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations).toEqual([]);

  const href = (await link.getAttribute("href")) ?? "";
  const file = await request.get(localUrl(ASSOCIATION, href));
  expect(file.status()).toBe(200);
  expect(file.headers()).toMatchObject({
    "content-type": "application/pdf",
    "cache-control": "private, no-store",
  });
  expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");
  // The other hosts do not serve it.
  for (const host of [ACADEMY, ADMIN]) {
    expect((await request.get(localUrl(host, href))).status()).toBe(404);
  }
});

test("a private document answers 404 or 403 at every address, like one that does not exist", async ({
  request,
}) => {
  const seeded = SEED_DOCUMENTS.map(({ file }) => file);
  const privateFile = SEED_DOCUMENTS.find(({ isPublic }) => !isPublic)?.file ?? "";
  // The sites refuse Payload's own addresses, public documents included.
  for (const host of [ASSOCIATION, ACADEMY]) {
    for (const path of [
      "/api/documents",
      ...seeded.map((name) => `/api/documents/file/${name}`),
      `/api/media/file/${privateFile}`,
      `/documents/${privateFile}`,
      "/documents/999999",
      "/documents/abc",
    ]) {
      expect((await request.get(localUrl(host, path))).status(), `${host}${path}`).not.toBe(200);
    }
  }
  const direct = await request.get(localUrl(ADMIN, `/api/documents/file/${privateFile}`));
  expect(direct.status()).toBe(403);
  const api = await request.get(localUrl(ADMIN, "/api/documents?limit=0"));
  expect(await api.text()).not.toContain(SEED_PRIVATE_DOCUMENT_TITLE);
});

test("the academy has no documents page; only the list is in the association's sitemap", async ({
  request,
}) => {
  expect((await request.get(localUrl(ACADEMY, "/documents"))).status()).toBe(404);
  const sitemapOf = async (host: string) =>
    (await request.get(localUrl(host, "/sitemap.xml"))).text();
  const own = await sitemapOf(ASSOCIATION);
  expect(own).toContain(`<loc>${localUrl(ASSOCIATION, "/documents")}</loc>`);
  expect(own).not.toContain("/documents/");
  expect(await sitemapOf(ACADEMY)).not.toContain("/documents");
});

test("the bureau page is made of ordinary blocks", async ({ page }) => {
  await page.goto(localUrl(ASSOCIATION, `/${SEED_BUREAU_PAGE.slug}`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Le bureau de l’association");
  const members = page.getByRole("region", { name: "Les membres du bureau" });
  await expect(members.getByRole("listitem")).toHaveCount(3);
  await expect(members.getByRole("heading", { name: "Prénom Exemple A." })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations).toEqual([]);
});
