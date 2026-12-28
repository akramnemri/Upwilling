import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { localUrl } from "./hosts";

// Audience measurement as a visitor meets it (Task 5.8b). The seeded sites leave the switch off, its default; what is
// counted when it is on is covered by the unit and integration tests.
const HOST = "careerboost.localhost";

test("nothing is sent and no cookie or storage is written while the switch is off", async ({
  page,
  context,
}) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/mesure") {
      sent.push(request.url());
    }
  });
  // Pages without a form: Turnstile keeps the network busy. The counter would send after the load event, so each page
  // is left only once the network has been quiet for a while.
  for (const path of ["/", "/actualites"]) {
    await page.goto(localUrl(HOST, path));
    await page.waitForLoadState("networkidle");
  }
  expect(sent).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
});

test("the privacy page lets a visitor refuse, remembers it, and lets them change their mind", async ({
  page,
}) => {
  await page.goto(localUrl(HOST, "/confidentialite"));
  await page.getByRole("button", { name: "Refuser la mesure" }).click();
  await expect(page.getByText("Vos visites ne sont pas comptées.")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Vos visites ne sont pas comptées.")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).include("main").analyze();
  expect(violations).toEqual([]);

  await page.getByRole("button", { name: "Accepter la mesure" }).click();
  await expect(page.getByRole("button", { name: "Refuser la mesure" })).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
});

test("the choice is on the privacy page only", async ({ page }) => {
  await page.goto(localUrl(HOST, "/mentions-legales"));
  await expect(page.getByRole("button", { name: "Refuser la mesure" })).toHaveCount(0);
});

test("the address that receives page views says nothing, and shows no page", async ({
  request,
}) => {
  const answer = await request.post(localUrl(HOST, "/mesure"), { data: { path: "/" } });
  expect(answer.status()).toBe(204);
  expect(await answer.text()).toBe("");
  expect((await request.get(localUrl(HOST, "/mesure"))).status()).toBe(405);
});
