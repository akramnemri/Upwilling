import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { SEED_COURSES, SEED_OUTLINE } from "../../scripts/seed-courses";
import {
  SEED_OTHER_TRAINER,
  SEED_STAFF,
  SEED_STAFF_PASSWORD,
  SEED_TRAINER,
} from "../../scripts/seed-data";
import { localUrl } from "./hosts";

// Online courses (Task 8.1) on the seeded test database: the admin preview of a lesson, and nothing on the sites.
// Every role, publication and order are covered by tests/integration/courses.test.ts.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const ADMIN = "admin.localhost";
const SITES = ["upwilling.localhost", "careerboost.localhost"] as const;
const [LESSON] = SEED_OUTLINE[0].lessons;

/** Logs in on the admin host: the session cookie stays in the page. Payload's API wants the token outside a page. */
async function logIn(page: Page, { email }: { email: string }) {
  const response = await page.request.post(localUrl(ADMIN, "/api/users/login"), {
    data: { email, password: SEED_STAFF_PASSWORD },
  });
  expect(response.status()).toBe(200);
  const { token } = (await response.json()) as { token: string };
  return { headers: { Authorization: `JWT ${token}` } };
}

/** The preview address of the seeded lesson, found as its trainer. */
async function previewPath(
  page: Page,
  session: Awaited<ReturnType<typeof logIn>>,
): Promise<string> {
  const query = new URLSearchParams({ "where[title][equals]": LESSON, depth: "0", draft: "true" });
  const response = await page.request.get(localUrl(ADMIN, `/api/lessons?${query}`), session);
  const { docs } = (await response.json()) as { docs: { id: number }[] };
  expect(docs).toHaveLength(1);
  return `/apercu/lecon/${docs[0]?.id}`;
}

test("a trainer previews their lesson with every block; nobody else does", async ({
  page,
  browser,
}) => {
  const session = await logIn(page, SEED_TRAINER);
  const path = await previewPath(page, session);
  const thirdParties: string[] = [];
  page.on("request", (request) => {
    if (!new URL(request.url()).hostname.endsWith("localhost")) {
      thirdParties.push(request.url());
    }
  });
  const response = await page.goto(localUrl(ADMIN, path));
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(LESSON);
  await expect(
    page.getByText(`${SEED_COURSES.published.title} › ${SEED_OUTLINE[0].module}`),
  ).toBeVisible();

  const image = page.getByRole("img", { name: "Schéma de démonstration (fond bleu)" });
  await expect(image).toBeVisible();
  expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(640);
  await expect(page.getByRole("button", { name: "Ouvrir le laboratoire" })).toBeDisabled();
  await expect(page.getByRole("link", { name: /^Vidéo : Présentation/ })).toHaveAttribute(
    "href",
    /^https:\/\/www\.youtube\.com\//,
  );
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations).toEqual([]);
  expect(thirdParties).toEqual([]);

  const href =
    (await page
      .getByRole("link", { name: "Télécharger la fiche récapitulative" })
      .getAttribute("href")) ?? "";
  const fileUrl = new URL(href, localUrl(ADMIN)).href;
  expect((await page.request.get(fileUrl, session)).status()).toBe(200);

  // Another trainer, then a visitor: not found, and no file.
  for (const account of [SEED_OTHER_TRAINER, null]) {
    const context = await browser.newContext();
    const other = await context.newPage();
    const theirs = account === null ? {} : await logIn(other, account);
    expect((await other.goto(localUrl(ADMIN, path)))?.status()).toBe(404);
    expect([403, 404]).toContain((await other.request.get(fileUrl, theirs)).status());
    await context.close();
  }
  for (const host of SITES) {
    for (const address of [path, new URL(fileUrl).pathname, "/api/courses", "/api/lessons"]) {
      const refused = await page.request.get(localUrl(host, address), session);
      expect(refused.status(), `${host}${address}`).toBe(404);
    }
  }
});

// Payload's own button is off while the course itself has no change, so new versions of its lessons could not go online.
test("a manager can publish a course that has no change of its own; its trainer has no such button", async ({
  page,
}) => {
  for (const [account, buttons] of [
    [SEED_STAFF.upwilling, 1],
    [SEED_TRAINER, 0],
  ] as const) {
    await logIn(page, account);
    await page.goto(localUrl(ADMIN, "/admin/collections/courses"));
    await page.getByRole("link", { name: SEED_COURSES.published.title }).click();
    await expect(page.getByRole("button", { name: "Enregistrer le brouillon" })).toBeVisible();
    const publish = page.getByRole("button", { name: "Publier le cours" });
    await expect(publish).toHaveCount(buttons);
    if (buttons === 1) {
      await expect(publish).toBeEnabled();
    }
  }
});

test("the sites do not mention the courses yet", async ({ request }) => {
  for (const host of SITES) {
    for (const path of ["/", "/sitemap.xml"]) {
      const body = await (await request.get(localUrl(host, path))).text();
      expect(body).not.toContain(SEED_COURSES.published.title);
      expect(body).not.toContain("/apercu");
    }
  }
});

// Task 8.5. In the other trainer's draft course, which no other test reads.
test("a trainer imports a Markdown file: remarks first, then the draft", async ({ page }) => {
  const session = await logIn(page, SEED_OTHER_TRAINER);
  const response = await page.request.get(
    localUrl(ADMIN, "/api/lessons?depth=0&draft=true"),
    session,
  );
  const { docs } = (await response.json()) as { docs: { id: number }[] };
  await page.goto(localUrl(ADMIN, `/admin/collections/lessons/${docs[0]?.id}`));
  const input = page.getByLabel("Importer du Markdown");
  const choose = (text: string) =>
    input.setInputFiles({
      name: "lecon.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(text),
    });

  await choose("Un texte\n\n<b>gras</b>");
  await expect(page.getByText(/^Ligne 3 : Le code HTML n’est pas accepté/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Remplacer le contenu" })).toHaveCount(0);

  await page.getByRole("button", { name: "Choisir un autre fichier" }).click();
  await choose("# Leçon importée\n\nUn texte importé.\n\n---\n");
  await expect(page.getByText(/^Ligne 5 : Les traits de séparation/)).toBeVisible();
  await page.getByRole("button", { name: "Remplacer le contenu" }).click();
  await expect(page.getByRole("heading", { name: "Leçon importée" })).toBeVisible();
  await expect(page.getByText("Un texte importé.")).toBeVisible();
});
