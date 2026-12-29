import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { SEED_COURSES, SEED_OUTLINE } from "../../scripts/seed-courses";
import { SEED_PUBLIC, SEED_STAFF, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";

// Access to the online courses (Task 8.2) on the seeded database, where the public account follows the published course. Who, when,
// the personal link and the orders are covered by tests/integration/enrollments.test.ts.
const ACADEMY = "upwilling.localhost";
const ADMIN = "admin.localhost";
const CLAIM = "/compte/cours/acces";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const [LESSON] = SEED_OUTLINE[0].lessons;

async function logInOnSite(page: Page) {
  await page.goto(localUrl(ACADEMY, "/compte/connexion"));
  await page.getByLabel("Adresse e-mail").fill(SEED_PUBLIC.email);
  await page.getByLabel("Mot de passe").fill(SEED_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Me connecter" }).click();
  await expect(page).toHaveURL(/\/compte$/);
}

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

// One after the other: both log in as the academy's manager, and of two logins of one account at the same instant, Payload
// keeps a single session.
test.describe.configure({ mode: "default" });

// One test: it opens the academy's switch, then closes it again.
test("a learner reads a lesson and its files while the academy allows it, and nobody else does", async ({
  page,
  browser,
  playwright,
}) => {
  const api = await playwright.request.newContext();
  const login = await api.post(localUrl(ADMIN, "/api/users/login"), {
    data: { email: SEED_STAFF.upwilling.email, password: SEED_STAFF_PASSWORD },
  });
  const { token } = (await login.json()) as { token: string };
  const headers = { Authorization: `JWT ${token}` };
  const find = async (path: string) =>
    (
      (await (await api.get(localUrl(ADMIN, `/api/${path}`), { headers })).json()) as {
        docs: { id: number; tenant: { slug: string } }[];
      }
    ).docs;
  const [lesson] = await find(`lessons?where[title][equals]=${encodeURIComponent(LESSON)}&depth=0`);
  const settings = (await find("site-settings?depth=1")).find(
    ({ tenant }) => tenant.slug === "upwilling",
  );
  const setSwitch = async (onlineCourses: boolean) => {
    const response = await api.patch(
      localUrl(ADMIN, `/api/site-settings/${String(settings?.id)}`),
      { headers, data: { features: { onlineCourses } } },
    );
    expect(response.status()).toBe(200);
  };
  const path = `/compte/cours/lecon/${String(lesson?.id)}`;

  await logInOnSite(page);
  expect((await page.goto(localUrl(ACADEMY, path)))?.status()).toBe(404);
  await page.goto(localUrl(ACADEMY, CLAIM));
  await expect(page.getByText("Les cours en ligne sont momentanément fermés.")).toBeVisible();

  await setSwitch(true);
  try {
    expect((await page.goto(localUrl(ACADEMY, path)))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(LESSON);
    const image = page.getByRole("img", { name: "Schéma de démonstration (fond bleu)" });
    await expect(image).toBeVisible();
    expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(640);
    const file = localUrl(
      ACADEMY,
      (await page
        .getByRole("link", { name: "Télécharger la fiche récapitulative" })
        .getAttribute("href")) ?? "",
    );
    // The header every browser sends: without it, Payload ignores the session cookie.
    const download = await page.request.get(file, { headers: { "Sec-Fetch-Site": "same-origin" } });
    expect(download.status()).toBe(200);
    expect(download.headers()["cache-control"]).toBe("private, no-store");
    await expectNoAxeViolations(page);

    const visitor = await browser.newContext();
    expect((await visitor.request.get(file)).status()).toBe(404);
    const visitorPage = await visitor.newPage();
    await visitorPage.goto(localUrl(ACADEMY, path));
    await expect(visitorPage).toHaveURL(/\/compte\/connexion$/);
    await visitorPage.goto(localUrl(ACADEMY, `${CLAIM}?token=x`));
    await expect(visitorPage.getByText("Connectez-vous d’abord")).toBeVisible();
    await expectNoAxeViolations(visitorPage);
    for (const address of [path, new URL(file).pathname, CLAIM]) {
      const refused = await visitor.request.get(localUrl("careerboost.localhost", address));
      expect(refused.status(), address).toBe(404);
    }
    await visitor.close();

    await page.goto(localUrl(ACADEMY, `${CLAIM}?token=${"0".repeat(64)}`));
    await page.getByRole("button", { name: "Ouvrir mon accès" }).click();
    await expect(page.getByText(/^Ce lien n’est plus valable/)).toBeVisible();
    await expectNoAxeViolations(page);
  } finally {
    await setSwitch(false);
    await api.dispose();
  }
  expect((await page.goto(localUrl(ACADEMY, path)))?.status()).toBe(404);
});

test("a manager finds the accesses in the admin", async ({ page }) => {
  await page.request.post(localUrl(ADMIN, "/api/users/login"), {
    data: { email: SEED_STAFF.upwilling.email, password: SEED_STAFF_PASSWORD },
  });
  await page.goto(localUrl(ADMIN, "/admin/collections/enrollments"));
  await page.getByRole("link", { name: SEED_PUBLIC.email }).click();
  await expect(page.getByLabel(/^Adresse e-mail de la personne/)).toHaveValue(SEED_PUBLIC.email);
  await expect(page.getByText(SEED_COURSES.published.title).first()).toBeVisible();
  await expect(page.getByText("Accès ouvert", { exact: true }).first()).toBeVisible();
});
