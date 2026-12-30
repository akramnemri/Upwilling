import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_PUBLIC, SEED_STAFF, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";
import { test } from "./test";

// Company orders (Task 7.1, AC-03) on the seeded test database, where they are closed as everywhere by default. Ordering, paying
// and who gets the last seats are covered by tests/integration/company-orders.test.ts; the rules of the transfers (Task 7.3, AC-08)
// by company-transfers.test.ts. No worker runs here: no invoice is made.
const ACADEMY = "upwilling.localhost";
const ADMIN = "admin.localhost";
const ORDERS = "/compte/commandes";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

// One after the other: the last test opens the academy's switches for a moment, and the first one checks that they are closed.
test.describe.configure({ mode: "default" });

async function logInOnSite(page: Page) {
  await page.goto(localUrl(ACADEMY, "/compte/connexion"));
  await page.getByLabel("Adresse e-mail").fill(SEED_PUBLIC.email);
  await page.getByLabel("Mot de passe").fill(SEED_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Me connecter" }).click();
  await expect(page).toHaveURL(/\/compte$/);
}

test("nothing offers to order while the academy has not opened it", async ({ page }) => {
  await page.goto(localUrl(ACADEMY, `/formations/${SEED_SESSION_TRAINING}`));
  await expect(page.getByRole("heading", { name: "Prochaines sessions" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Commander pour mon entreprise/ })).toHaveCount(0);
});

test("the order pages ask to log in, then show the person's own orders only", async ({ page }) => {
  for (const path of [ORDERS, `${ORDERS}/1`, `${ORDERS}/nouvelle?session=1`]) {
    await page.goto(localUrl(ACADEMY, path));
    await expect(page).toHaveURL(/\/compte\/connexion$/);
  }
  await logInOnSite(page);

  await page.goto(localUrl(ACADEMY, ORDERS));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoAxeViolations(page);
  for (const path of [`${ORDERS}/999999`, `${ORDERS}/abc`, `${ORDERS}/nouvelle?session=999999`]) {
    const response = await page.goto(localUrl(ACADEMY, path));
    expect(response?.status()).toBe(404);
  }
});

test("the association has no order pages", async ({ page }) => {
  for (const path of [ORDERS, `${ORDERS}/1`, `${ORDERS}/nouvelle?session=1`]) {
    const response = await page.goto(localUrl("careerboost.localhost", path));
    expect(response?.status()).toBe(404);
  }
});

test("a company orders by transfer, and a manager records the money in the admin", async ({
  page,
  browser,
}) => {
  const manager = await browser.newContext();
  const adminPage = await manager.newPage();
  const login = await manager.request.post(localUrl(ADMIN, "/api/users/login"), {
    data: { email: SEED_STAFF.upwilling.email, password: SEED_STAFF_PASSWORD },
  });
  const { token } = (await login.json()) as { token: string };
  const headers = { Authorization: `JWT ${token}` };
  const find = async <T>(path: string): Promise<T[]> =>
    (
      (await (await manager.request.get(localUrl(ADMIN, `/api/${path}`), { headers })).json()) as {
        docs: T[];
      }
    ).docs;
  const settings = (
    await find<{ id: number; tenant: { slug: string } }>("site-settings?depth=1")
  ).find(({ tenant }) => tenant.slug === "upwilling");
  const setSwitches = async (isOpen: boolean) => {
    const response = await manager.request.patch(
      localUrl(ADMIN, `/api/site-settings/${String(settings?.id)}`),
      { headers, data: { features: { companyOrders: isOpen, bankTransfers: isOpen } } },
    );
    expect(response.status()).toBe(200);
  };
  // In 30 days: soon enough for a deadline before the usual one, late enough for a transfer.
  const [session] = await find<{ id: number }>(
    "public-sessions?where[status][equals]=open&sort=startsAt&depth=0&limit=1",
  );

  await logInOnSite(page);
  await setSwitches(true);
  try {
    await page.goto(localUrl(ACADEMY, `${ORDERS}/nouvelle?session=${String(session?.id)}`));
    await page.getByLabel(/^Raison sociale/).fill("Société Exemple");
    await page.getByLabel(/^Numéro SIREN/).fill("123456782");
    await page.getByLabel(/^Adresse de facturation/).fill("1 rue de l’Exemple");
    await page.getByLabel(/^Votre nom et prénom/).fill("Prénom Exemple");
    await page.getByLabel("Personne 1 : nom et prénom").fill("Personne Exemple");
    await page.getByLabel("Personne 1 : adresse e-mail").fill("personne@example.test");
    await page.getByLabel(/^Je commande au nom de cette entreprise/).check();
    await expect(page.getByLabel("Votre numéro de bon de commande")).toHaveCount(0);
    await page.getByLabel("Virement bancaire").check();
    await page.getByLabel("Votre numéro de bon de commande").fill("BC-TEST-1");
    await expectNoAxeViolations(page);
    await page.getByRole("button", { name: "Commander et payer par virement" }).click();

    await expect(page).toHaveURL(/\/compte\/commandes\/\d+$/);
    await expect(page.getByText("Virement attendu")).toBeVisible();
    await expect(page.getByText("BC-TEST-1")).toBeVisible();
    await expect(page.getByRole("button", { name: "Payer cette commande" })).toHaveCount(0);
    await expectNoAxeViolations(page);
    // Loaded again, so that the server draws it: the browser must find the same page (React errors 418, 423 and 425).
    const mismatches: string[] = [];
    const keepMismatch = (text: string) => {
      if (/hydrat|Minified React error #4(18|23|25)/i.test(text)) mismatches.push(text);
    };
    page.on("pageerror", (error) => {
      keepMismatch(error.message);
    });
    page.on("console", (message) => {
      keepMismatch(message.text());
    });
    await page.reload();
    await expect(page.getByRole("button", { name: "Annuler cette commande" })).toBeEnabled();
    await page.waitForLoadState("networkidle");
    expect(mismatches).toEqual([]);
    const orderUrl = page.url();
    const orderId = orderUrl.split("/").at(-1) ?? "";
    const [{ totalCents } = { totalCents: 0 }] = await find<{ totalCents: number }>(
      `company-orders?where[id][equals]=${orderId}&depth=0`,
    );

    await adminPage.goto(localUrl(ADMIN, `/admin/collections/company-orders/${orderId}`));
    // Opened by its address: the session shows its date, not « Chargement en cours… » for ever (SessionField.tsx).
    await expect(adminPage.locator("#field-session")).toContainText(
      /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/,
    );
    const amount = adminPage.getByLabel("Montant reçu, en euros");
    const record = adminPage.getByRole("button", { name: "Enregistrer le virement reçu" });
    await expect(record).toBeDisabled();
    await amount.fill("1");
    await adminPage
      .getByLabel("Reçu le")
      .fill(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }));
    await record.click();
    await expect(adminPage.getByText(/^Le montant reçu n’est pas celui/)).toBeVisible();
    await amount.fill((totalCents / 100).toFixed(2).replace(".", ","));
    await record.click();
    await expect(adminPage.getByText(/^Virement enregistré : /)).toBeVisible();
    await expect(record).toHaveCount(0);

    await page.goto(orderUrl);
    await expect(page.getByText("Vos places sont confirmées")).toBeVisible();
  } finally {
    await setSwitches(false);
    await manager.close();
  }
});
