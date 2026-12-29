import AxeBuilder from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page } from "@playwright/test";

import { SEED_COURSES, SEED_OUTLINE } from "../../scripts/seed-courses";
import { SEED_PUBLIC, SEED_STAFF, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";
import { test } from "./test";

// Access to the online courses (Task 8.2) and learner space (Task 8.3) on the seeded database, where the public account follows the published course. Who, when,
// the personal link and the orders are covered by tests/integration/enrollments.test.ts.
const ACADEMY = "upwilling.localhost";
const ADMIN = "admin.localhost";
const CLAIM = "/compte/cours/acces";
const LINK = `/compte/cours/lien?token=${"0".repeat(64)}`;
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const [LESSON, SECOND_LESSON] = SEED_OUTLINE[0].lessons;

/** The academy's manager, through Payload's API on the admin's host. */
async function asManager(api: APIRequestContext) {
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
  const lessonPath = async (title: string) => {
    const [lesson] = await find(
      `lessons?where[title][equals]=${encodeURIComponent(title)}&depth=0`,
    );
    return `/compte/cours/lecon/${String(lesson?.id)}`;
  };
  return { setSwitch, lessonPath };
}

async function logInOnSite(page: Page) {
  await page.goto(localUrl(ACADEMY, "/compte/connexion"));
  await submitLogin(page);
  await expect(page).toHaveURL(/\/compte$/);
}

async function submitLogin(page: Page) {
  await page.getByLabel("Adresse e-mail").fill(SEED_PUBLIC.email);
  await page.getByLabel("Mot de passe").fill(SEED_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Me connecter" }).click();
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
  const { setSwitch, lessonPath } = await asManager(api);
  const path = await lessonPath(LESSON);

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
    for (const address of [path, new URL(file).pathname, CLAIM, LINK, "/compte/cours"]) {
      const refused = await visitor.request.get(localUrl("careerboost.localhost", address));
      expect(refused.status(), address).toBe(404);
    }
    await visitor.close();
  } finally {
    await setSwitch(false);
    await api.dispose();
  }
  expect((await page.goto(localUrl(ACADEMY, path)))?.status()).toBe(404);
});

test("the personal link is kept through the login, and its secret shows in no address", async ({
  page,
  playwright,
}) => {
  const api = await playwright.request.newContext();
  const { setSwitch } = await asManager(api);
  await setSwitch(true);
  try {
    const addresses: string[] = [];
    page.on("request", (request) => {
      addresses.push(request.url(), request.headers()["referer"] ?? "");
    });
    // The address of an invitation sent before Task 8.3 works as well.
    await page.goto(localUrl(ACADEMY, LINK.replace("/lien", "/acces")));
    await expect(page).toHaveURL(localUrl(ACADEMY, CLAIM));
    await page.goto(localUrl(ACADEMY, LINK));
    await expect(page).toHaveURL(localUrl(ACADEMY, CLAIM));
    await expect(page.getByText("Connectez-vous d’abord")).toBeVisible();
    await expectNoAxeViolations(page);

    addresses.length = 0;
    await page.getByRole("link", { name: "Connectez-vous" }).click();
    await expect(page).toHaveURL(localUrl(ACADEMY, "/compte/connexion"));
    await submitLogin(page);
    await expect(page).toHaveURL(localUrl(ACADEMY, CLAIM));
    await page.getByRole("button", { name: "Ouvrir mon accès" }).click();
    await expect(page.getByText(/^Ce lien n’est plus valable/)).toBeVisible();
    await expectNoAxeViolations(page);
    expect(await page.content()).not.toContain("0".repeat(64));
    expect(addresses.filter((address) => address.includes("token"))).toEqual([]);
  } finally {
    await setSwitch(false);
    await api.dispose();
  }
});

test("a learner finds the course, resumes it and marks lessons, also without JavaScript", async ({
  page,
  browser,
  playwright,
}) => {
  const api = await playwright.request.newContext();
  const { setSwitch, lessonPath } = await asManager(api);
  const done = page.getByText("Leçon terminée", { exact: true });
  const finish = page.getByRole("button", { name: "Marquer comme terminée" });
  const undo = page.getByRole("button", { name: "Marquer comme non terminée" });
  const lessons = [await lessonPath(SECOND_LESSON), await lessonPath(LESSON)];
  await setSwitch(true);
  try {
    await logInOnSite(page);
    // The first lesson is opened last; an earlier try may have left some finished.
    for (const path of lessons) {
      await page.goto(localUrl(ACADEMY, path));
      if (await undo.isVisible()) {
        await undo.click();
      }
      await expect(finish).toBeVisible();
    }

    await page.goto(localUrl(ACADEMY, "/compte"));
    await page.getByRole("link", { name: "Mes formations" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mes formations");
    await expect(page.getByText("Accès sans date de fin.")).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole("link", { name: SEED_COURSES.published.title }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SEED_COURSES.published.title);
    await expect(page.getByText("0 leçon terminée sur 3 (0 %)")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Télécharger la fiche récapitulative" }),
    ).toBeVisible();
    await expectNoAxeViolations(page);
    // Links that were only on screen, and that Next.js may prefetch, do not count as opened.
    await page.waitForLoadState("networkidle");
    await page.reload();
    await expect(page.getByText(`Leçon : ${LESSON}`).first()).toBeVisible();

    await page.getByRole("link", { name: "Reprendre" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(LESSON);
    await finish.click();
    await expect(done).toBeVisible();
    await expect(undo).toBeFocused();
    await expectNoAxeViolations(page);
    await page.getByRole("navigation", { name: "Leçons voisines" }).getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SECOND_LESSON);
    await expect(done).toBeHidden();
    await page.getByRole("link", { name: SEED_COURSES.published.title }).click();
    await expect(page.getByText("1 leçon terminée sur 3 (33 %)")).toBeVisible();

    const plain = await browser.newContext({
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
      viewport: { width: 360, height: 740 },
    });
    const plainPage = await plain.newPage();
    await plainPage.goto(localUrl(ACADEMY, lessons[1]));
    await plainPage.getByRole("button", { name: "Marquer comme non terminée" }).click();
    await expect(plainPage.getByRole("button", { name: "Marquer comme terminée" })).toBeVisible();
    await plainPage.getByText("Programme du cours").click();
    await expect(plainPage.getByRole("link", { name: SECOND_LESSON }).last()).toBeVisible();
    await plain.close();

    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(localUrl(ACADEMY, lessons[1]));
    await expect(finish).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await expectNoAxeViolations(page);
  } finally {
    await setSwitch(false);
    await api.dispose();
  }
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
