import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { SEED_TRAININGS } from "../../scripts/seed-catalog";
import { localUrl } from "./hosts";

// Public forms (Tasks 5.4, 6.3; CB-07, AC-07, AC-17) on the seeded test database. Who may read the messages, the limits, duplicates, the
// notification and the kill switch are covered by tests/integration/forms.test.ts and company-requests.test.ts.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Cloudflare's test widget fills its hidden field after a moment; a token works once (see accounts.spec.ts). */
async function turnstileReady(page: Page): Promise<void> {
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, {
    timeout: 15_000,
  });
}

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    // Cloudflare's own frame is not ours to fix.
    .exclude("iframe")
    .analyze();
  expect(violations).toEqual([]);
}

const unique = () => `e2e-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.test`;

for (const host of ["upwilling.localhost", "careerboost.localhost"]) {
  test(`${host}: the contact form lists what to correct, then confirms`, async ({ page }) => {
    await page.goto(localUrl(host, "/contact"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nous contacter");
    await expectAccessible(page);

    await page.getByLabel("Nom").fill("Prénom Exemple");
    await page.getByLabel("Adresse e-mail").fill("pas-une-adresse");
    await page.getByRole("button", { name: "Envoyer le message" }).click();
    await expect(page.getByRole("heading", { level: 2, name: /à corriger/ })).toBeVisible();
    // What was typed is still there; the summary's links lead to the fields.
    await expect(page.getByLabel("Nom")).toHaveValue("Prénom Exemple");
    await page.getByRole("link", { name: "Adresse e-mail" }).click();
    const email = page.getByLabel("Adresse e-mail");
    await expect(email).toBeFocused();
    await expect(email).toHaveAccessibleDescription(/adresse e-mail valide/);
    await expectAccessible(page);

    await email.fill(unique());
    await page.getByLabel("Objet").fill("Objet synthétique");
    await page.getByRole("textbox", { name: "Message" }).fill("Bonjour, un message synthétique.");
    await turnstileReady(page);
    await page.getByRole("button", { name: "Envoyer le message" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Message envoyé" })).toBeVisible();
  });
}

test("the volunteer form keeps the choices after a refusal, then confirms", async ({ page }) => {
  await page.goto(localUrl("careerboost.localhost", "/benevolat"));
  await page.getByLabel("Nom").fill("Prénom Exemple");
  await page.getByLabel("Communication").check();
  await page.getByLabel("Quelques heures par mois").check();
  await page.getByRole("button", { name: "Envoyer ma candidature" }).click();
  await expect(page.getByRole("heading", { level: 2, name: /à corriger/ })).toBeVisible();
  await expect(page.getByLabel("Communication")).toBeChecked();
  await expect(page.getByLabel("Quelques heures par mois")).toBeChecked();
  await expectAccessible(page);

  await page.getByLabel("Adresse e-mail").fill(unique());
  await page
    .getByLabel("Pourquoi souhaitez-vous nous rejoindre ?")
    .fill("Une motivation synthétique.");
  await turnstileReady(page);
  await page.getByRole("button", { name: "Envoyer ma candidature" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Candidature envoyée" })).toBeVisible();
});

test("a company asks for the training it was reading about", async ({ page }) => {
  const { slug, title } = SEED_TRAININGS[0] ?? { slug: "", title: "" };
  await page.goto(localUrl("upwilling.localhost", `/formations/${slug}`));
  await page.getByRole("main").getByRole("link", { name: "Demander un devis" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Former vos équipes");
  const training = page.getByLabel("Formation souhaitée");
  await expect(training).toHaveValue(slug);
  await expect(training.locator("option:checked")).toHaveText(title);
  await expectAccessible(page);

  // Another choice survives a refusal, like everything typed.
  const other = SEED_TRAININGS[1]?.slug ?? "";
  await training.selectOption(other);
  await page.getByRole("textbox", { name: "Nom (obligatoire)" }).fill("Prénom Exemple");
  await page.getByLabel("Nombre de personnes à former").fill("douze");
  await page.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(page.getByRole("heading", { level: 2, name: /à corriger/ })).toBeVisible();
  await expect(training).toHaveValue(other);
  await expect(page.getByLabel("Nombre de personnes à former")).toHaveValue("douze");
  await expectAccessible(page);

  await page.getByLabel("Adresse e-mail").fill(unique());
  await page.getByLabel("Entreprise").fill("Société Exemple");
  await page.getByLabel("Nombre de personnes à former").fill("12");
  await page.getByLabel("Votre besoin").fill("Une demande synthétique.");
  await turnstileReady(page);
  await page.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Demande envoyée" })).toBeVisible();
});

test("the company form ignores an unknown training and exists on the academy only", async ({
  page,
  request,
}) => {
  await page.goto(localUrl("upwilling.localhost", "/formation-entreprise?formation=inconnue"));
  await expect(page.getByLabel("Formation souhaitée")).toHaveValue("");
  for (const host of ["careerboost.localhost", "admin.localhost"]) {
    const response = await request.get(localUrl(host, "/formation-entreprise"), {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(404);
  }
});

test("the academy's contact page offers an appointment and the company form", async ({ page }) => {
  await page.goto(localUrl("upwilling.localhost", "/contact"));
  await expect(page.getByRole("link", { name: "Prendre rendez-vous" })).toHaveAttribute(
    "href",
    "https://example.com/rendez-vous",
  );
  await expect(
    page.getByRole("link", { name: "Demander un devis pour votre entreprise" }),
  ).toHaveAttribute("href", "/formation-entreprise");
  await page.goto(localUrl("careerboost.localhost", "/contact"));
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(0);
});

test("the volunteer form exists on Career Boost only, no form on the admin host", async ({
  request,
}) => {
  const academy = await request.get(localUrl("upwilling.localhost", "/benevolat"));
  expect(academy.status()).toBe(404);
  for (const path of ["/contact", "/benevolat"]) {
    const admin = await request.get(localUrl("admin.localhost", path), { maxRedirects: 0 });
    expect(admin.status()).toBe(404);
  }
});

test("the header and footer around a form only hold links that lead somewhere", async ({
  page,
}) => {
  for (const [host, path, links] of [
    ["upwilling.localhost", "/contact", ["/contact"]],
    ["careerboost.localhost", "/contact", ["/contact", "/benevolat"]],
    ["careerboost.localhost", "/benevolat", ["/contact", "/benevolat"]],
  ] as const) {
    await page.goto(localUrl(host, path));
    // Sections of the future home page (`#tarifs`, `#adherer`): they do not exist here.
    await expect(page.locator('header a[href^="#"], footer a[href^="#"]')).toHaveCount(0);
    for (const link of links) {
      await expect(page.locator(`footer a[href="${link}"]`)).toHaveCount(1);
    }
  }
});
