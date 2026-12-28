import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { SEED_PUBLIC, SEED_STAFF_PASSWORD } from "../../scripts/seed-data";
import { localUrl } from "./hosts";

// Launch checks of the association's site (Task 5.9): its key pages, on a phone and on a computer.
const ASSOCIATION = "careerboost.localhost";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PATHS = [
  "/",
  "/actualites",
  "/documents",
  "/contact",
  "/benevolat",
  "/adhesion",
  "/don",
  "/compte/connexion",
  "/compte/inscription",
  "/mentions-legales",
];

/** What the browser blocked because of the Content-Security-Policy, also when the script hides the error. */
async function watchPolicy(page: Page): Promise<string[]> {
  const refused: string[] = [];
  await page.exposeFunction("reportRefusal", (refusal: string) => refused.push(refusal));
  await page.addInitScript(() => {
    // Cloudflare's own frame has its own policy.
    if (window === window.top) {
      document.addEventListener("securitypolicyviolation", (event) => {
        (window as unknown as { reportRefusal: (refusal: string) => void }).reportRefusal(
          `${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}`,
        );
      });
    }
  });
  return refused;
}

async function expectGoodPage(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    // Cloudflare's own frame is not ours to fix.
    .exclude("iframe")
    .analyze();
  expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
  // Nothing to scroll sideways.
  const { content, screen } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(content).toBeLessThanOrEqual(screen);
}

for (const [device, viewport] of Object.entries({
  phone: { width: 360, height: 780 },
  computer: { width: 1280, height: 800 },
})) {
  test.describe(device, () => {
    test.use({ viewport });

    for (const path of PATHS) {
      test(`${path} is accessible and loads under its security policy`, async ({ page }) => {
        const refused = await watchPolicy(page);
        const response = await page.goto(localUrl(ASSOCIATION, path), { waitUntil: "load" });
        expect(response?.headers()["content-security-policy"]).toMatch(/'nonce-[0-9a-f]{32}'/);
        // Payload's, for the admin only (next.config.ts): it would double the first request of every visitor.
        expect(response?.headers()["critical-ch"]).toBeUndefined();
        await expectGoodPage(page);
        expect(refused).toEqual([]);
      });
    }

    test("the account is accessible, and its form works under the policy", async ({ page }) => {
      const refused = await watchPolicy(page);
      await page.goto(localUrl(ASSOCIATION, "/compte/connexion"));
      await page.getByLabel("Adresse e-mail").fill(SEED_PUBLIC.email);
      await page.getByLabel("Mot de passe").fill(SEED_STAFF_PASSWORD);
      await page.getByRole("button", { name: "Me connecter" }).click();
      await expect(page).toHaveURL(/\/compte$/);
      await expectGoodPage(page);
      expect(refused).toEqual([]);
    });
  });
}

test("an injected inline script does not run", async ({ page }) => {
  const refused = await watchPolicy(page);
  await page.goto(localUrl(ASSOCIATION, "/contact"));
  const ran = await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.injected = true";
    document.body.append(script);
    return "injected" in window;
  });
  expect(ran).toBe(false);
  // Also proves that the other tests would see a refusal.
  await expect.poll(() => refused.length).toBe(1);
});

test("the admin's login page loads under its policy", async ({ page }) => {
  const refused = await watchPolicy(page);
  const response = await page.goto(localUrl("admin.localhost", "/admin/login"));
  expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
  expect(response?.headers()["critical-ch"]).toBeDefined();
  await expect(page.locator('input[name="email"]')).toBeVisible();
  expect(refused).toEqual([]);
});
