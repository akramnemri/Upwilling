import { expect, test } from "@playwright/test";

import { SEED_PAGE_SLUG, SEED_PAGES } from "../../scripts/seed-data";
import { localUrl } from "./hosts";

// Task 3.2: the same slug on both sites, each host shows its own site's page. Needs the seeded test database
// (`pnpm migrate` + `pnpm seed` against app_test; CI does both before this step).
for (const site of ["upwilling", "careerboost"] as const) {
  test(`${site}.localhost/${SEED_PAGE_SLUG} shows its own site's page`, async ({ page }) => {
    const response = await page.goto(localUrl(`${site}.localhost`, `/${SEED_PAGE_SLUG}`));

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SEED_PAGES[site].title);
    const otherSite = site === "upwilling" ? "careerboost" : "upwilling";
    await expect(page.getByText(SEED_PAGES[otherSite].title)).toHaveCount(0);
  });
}

test("the admin host serves no site page", async ({ request }) => {
  const response = await request.get(localUrl("admin.localhost", `/${SEED_PAGE_SLUG}`), {
    maxRedirects: 0,
  });
  expect(response.status()).toBe(404);
});
