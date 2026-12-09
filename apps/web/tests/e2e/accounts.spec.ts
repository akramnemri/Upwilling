import { expect, test, type Page } from "@playwright/test";

import { SEED_PUBLIC, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";

// Account pages (Task 3.4b) on the seeded test database. The verification link itself is covered by the
// integration tests (tests/integration/accounts.test.ts): no worker sends emails here. Locally the session cookie
// is host-only, so the shared session across sites is checked on recette (manual test).

/**
 * Turnstile (Task 3.4e) runs with Cloudflare's always-pass test keys here: the widget loads from Cloudflare and fills
 * its hidden field with a dummy token after a moment. A token works once, so wait for a fresh one before each send.
 */
async function turnstileReady(page: Page): Promise<void> {
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, {
    timeout: 15_000,
  });
}

test("sign-up answers « check your email » and keeps the address after a refused password", async ({
  page,
}) => {
  await page.goto(localUrl("careerboost.localhost", "/compte/inscription"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Créer un compte");
  const email = `e2e-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.test`;

  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill("court123");
  await turnstileReady(page);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(
    page.getByText("Le mot de passe doit contenir au moins 12 caractères."),
  ).toBeVisible();
  await expect(page.getByLabel("Adresse e-mail")).toHaveValue(email);

  await page.getByLabel("Mot de passe").fill("une phrase de passe synthétique");
  await turnstileReady(page);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByText("Vérifiez votre boîte de réception")).toBeVisible();
});

test("sign-up without the anti-bot check is refused, with a French explanation", async ({
  page,
}) => {
  // Cloudflare unreachable from the browser (blocked script): no token reaches the server.
  await page.route("https://challenges.cloudflare.com/**", (route) => route.abort());
  await page.goto(localUrl("careerboost.localhost", "/compte/inscription"));
  // Next.js adds its own empty role="alert" route announcer, so look in the page's region.
  await expect(
    page.getByRole("region", { name: "Créer un compte" }).getByRole("alert"),
  ).toContainText("La vérification anti-robot n’a pas pu se charger.");

  await page.getByLabel("Adresse e-mail").fill(`e2e-bot-${Date.now()}@example.test`);
  await page.getByLabel("Mot de passe").fill("une phrase de passe synthétique");
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByText("Vérification anti-robot échouée. Réessayez.")).toBeVisible();
});

test("login opens the account page, logout ends the session", async ({ page }) => {
  await page.goto(localUrl("upwilling.localhost", "/compte"));
  // Logged out: the account page sends to the login page.
  await expect(page).toHaveURL(/\/compte\/connexion$/);

  await page.getByLabel("Adresse e-mail").fill(SEED_PUBLIC.email);
  await page.getByLabel("Mot de passe").fill("pas le bon mot de passe");
  await page.getByRole("button", { name: "Me connecter" }).click();
  // Next.js adds its own empty role="alert" route announcer, so look in the form's region.
  await expect(page.getByRole("region", { name: "Connexion" }).getByRole("alert")).toContainText(
    "Adresse e-mail ou mot de passe incorrect.",
  );

  await page.getByLabel("Mot de passe").fill(SEED_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Me connecter" }).click();
  await expect(page).toHaveURL(/\/compte$/);
  await expect(page.getByText(SEED_PUBLIC.email)).toBeVisible();

  const cookie = (await page.context().cookies()).find((item) => item.name === "payload-token");
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", domain: "upwilling.localhost" });

  await page.getByRole("button", { name: "Me déconnecter" }).click();
  await expect(page).toHaveURL(/\/compte\/connexion$/);
  await page.goto(localUrl("upwilling.localhost", "/compte"));
  await expect(page).toHaveURL(/\/compte\/connexion$/);
});

test("a wrong verification link says so", async ({ page }) => {
  await page.goto(localUrl("upwilling.localhost", `/compte/verification?token=${"0".repeat(40)}`));
  await page.getByRole("button", { name: "Confirmer mon adresse e-mail" }).click();
  await expect(page.getByText("Lien invalide ou déjà utilisé")).toBeVisible();
});

test("forgot password: reached from login, answers « check your email » for any address", async ({
  page,
}) => {
  await page.goto(localUrl("careerboost.localhost", "/compte/connexion"));
  await page.getByRole("link", { name: "Mot de passe oublié ?" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mot de passe oublié");

  await page.getByLabel("Adresse e-mail").fill("pas-une-adresse");
  await page.getByRole("button", { name: "Recevoir le lien" }).click();
  await expect(page.getByText("Saisissez une adresse e-mail valide.")).toBeVisible();

  // No account has this address: the answer is the same as for one that does.
  await page.getByLabel("Adresse e-mail").fill(`inconnu-${Date.now()}@example.test`);
  await page.getByRole("button", { name: "Recevoir le lien" }).click();
  await expect(page.getByText("Vérifiez votre boîte de réception")).toBeVisible();
});

test("a wrong reset link refuses a short password first, then says the link is invalid", async ({
  page,
}) => {
  await page.goto(
    localUrl("upwilling.localhost", `/compte/nouveau-mot-de-passe?token=${"0".repeat(40)}`),
  );
  await page.getByRole("textbox", { name: /^Nouveau mot de passe/ }).fill("court123");
  await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
  await expect(
    page.getByText("Le mot de passe doit contenir au moins 12 caractères."),
  ).toBeVisible();

  await page
    .getByRole("textbox", { name: /^Nouveau mot de passe/ })
    .fill("une phrase de passe synthétique");
  await page.getByRole("button", { name: "Enregistrer le mot de passe" }).click();
  await expect(page.getByText("Lien invalide ou expiré")).toBeVisible();
  await expect(page.getByRole("link", { name: "Demandez un nouveau lien" })).toBeVisible();
});

test("too many login attempts from one address are refused with a French message", async ({
  page,
}) => {
  // Caddy sets X-Real-IP in front of the app (Task 3.4d); here the test plays Caddy with an address of its own,
  // so the other tests' attempts are not counted with these.
  await page.setExtraHTTPHeaders({
    "x-real-ip": `198.51.100.${Math.floor(Math.random() * 250) + 1}`,
  });
  await page.goto(localUrl("careerboost.localhost", "/compte/connexion"));
  const alert = page.getByRole("region", { name: "Connexion" }).getByRole("alert");
  for (let attempt = 1; attempt <= 11; attempt += 1) {
    await page.getByLabel("Adresse e-mail").fill(`inconnu-${attempt}@example.test`);
    await page.getByLabel("Mot de passe").fill("pas le bon mot de passe");
    await page.getByRole("button", { name: "Me connecter" }).click();
    await expect(alert).toContainText(
      attempt <= 10
        ? "Adresse e-mail ou mot de passe incorrect."
        : "Trop de tentatives. Réessayez dans quelques minutes.",
    );
  }
});

test("account pages exist on the sites only", async ({ request }) => {
  for (const path of [
    "/compte/connexion",
    "/compte/mot-de-passe-oublie",
    "/compte/nouveau-mot-de-passe",
  ]) {
    const response = await request.get(localUrl("admin.localhost", path), { maxRedirects: 0 });
    expect(response.status()).toBe(404);
  }
});
