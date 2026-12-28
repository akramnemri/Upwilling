import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { seed } from "../../scripts/seed-data";
import { getLogger } from "../../src/lib/logger";
import { receivePageView } from "../../src/modules/analytics/server";
import {
  countPageView,
  countReferrer,
  deleteOldPageCounters,
} from "../../src/modules/analytics/services/page-counters";
import { MAX_VIEWS_PER_MINUTE } from "../../src/modules/analytics/services/receive-page-view";
import config from "../../src/payload.config";
import { loadSiteIds, type Site } from "./support";

// Page counters (Task 5.8b, ADR-028) against a real database: what a browser may add, what never enters the tables,
// and what a stranger can do at most. The browser side has its own unit tests.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const BROWSER =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const ORIGINS: Record<Site, string> = {
  upwilling: "http://upwilling.localhost:3000",
  careerboost: "http://careerboost.localhost:3000",
};
const PATHS = new Set(["/", "/contact", "/formateurs/prenom-exemple"]);
const listPaths = () => Promise.resolve(PATHS);

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;

const execute = (query: ReturnType<typeof sql>) =>
  (
    payload.db as unknown as {
      drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
    }
  ).drizzle.execute(query);

const measure = (site: Site, audienceMeasurement: boolean) =>
  payload.update({
    collection: "site-settings",
    id: settingsId[site],
    data: { features: { audienceMeasurement } },
    overrideAccess: true,
  });

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  await measure("upwilling", true);
  await measure("careerboost", true);
}, 120_000);

/** Each test has its own minute, so the cap of one never reaches the next. */
let now = new Date("2027-06-15T10:00:00Z");
beforeEach(async () => {
  now = new Date(now.getTime() + 60_000);
  await execute(sql`DELETE FROM "analytics_page_views"`);
  await execute(sql`DELETE FROM "analytics_referrers"`);
});

afterAll(async () => {
  await payload.destroy();
});

type Call = { site?: Site; headers?: Record<string, string | null>; raw?: string };

async function view(body: unknown, { site = "upwilling", headers = {}, raw }: Call = {}) {
  const sent = new Headers({ origin: ORIGINS[site], "user-agent": BROWSER });
  for (const [name, value] of Object.entries(headers)) {
    if (value === null) {
      sent.delete(name);
    } else {
      sent.set(name, value);
    }
  }
  const response = await receivePageView(
    new Request(`${ORIGINS[site]}/mesure`, {
      method: "POST",
      headers: sent,
      body: raw ?? JSON.stringify(body),
    }),
    { tenant: site, origin: ORIGINS[site] },
    listPaths,
    now,
  );
  // The same answer whatever happened.
  expect(response.status).toBe(204);
  expect(await response.text()).toBe("");
}

const pages = async () =>
  (
    await execute(
      sql`SELECT "tenant_id", "day"::text, "path", "views" FROM "analytics_page_views" ORDER BY "tenant_id", "path"`,
    )
  ).rows;
const referrers = async () =>
  (await execute(sql`SELECT "domain", "views" FROM "analytics_referrers" ORDER BY "domain"`)).rows;

describe("counting", () => {
  it("adds one per view, per site, page and day in Paris", async () => {
    await view({ path: "/" });
    await view({ path: "/" });
    await view({ path: "/contact?email=personne@example.test#x" });
    await view({ path: "/" }, { site: "careerboost" });
    // 23:30 in Paris, then after midnight there.
    now = new Date("2027-07-14T21:30:00Z");
    await view({ path: "/" });
    now = new Date("2027-07-14T22:30:00Z");
    await view({ path: "/" });
    const rows = await pages();
    expect(rows).toHaveLength(5);
    expect(rows).toEqual(
      expect.arrayContaining([
        { tenant_id: tenantId.upwilling, day: "2027-06-15", path: "/", views: 2 },
        { tenant_id: tenantId.upwilling, day: "2027-06-15", path: "/contact", views: 1 },
        { tenant_id: tenantId.careerboost, day: "2027-06-15", path: "/", views: 1 },
        { tenant_id: tenantId.upwilling, day: "2027-07-14", path: "/", views: 1 },
        { tenant_id: tenantId.upwilling, day: "2027-07-15", path: "/", views: 1 },
      ]),
    );
  });

  it("loses none of many simultaneous views", async () => {
    await Promise.all(
      Array.from({ length: 100 }, () => view({ path: "/", referrer: "annuaire.exemple.fr" })),
    );
    expect(await pages()).toMatchObject([{ path: "/", views: 100 }]);
    expect(await referrers()).toEqual([{ domain: "annuaire.exemple.fr", views: 100 }]);
  });

  it("counts a person's page without the person, and a referrer apart from the page", async () => {
    await view({ path: "/formateurs/prenom-exemple", referrer: "Annuaire.Exemple.fr" });
    expect(await pages()).toMatchObject([{ path: "/formateurs/[slug]", views: 1 }]);
    expect(await referrers()).toEqual([{ domain: "annuaire.exemple.fr", views: 1 }]);
  });

  it("keeps the view but not a referrer that is no public host name, or is the site itself", async () => {
    for (const referrer of [
      "192.0.2.1",
      "exemple.fr:8080",
      "a@exemple.fr",
      "upwilling.localhost",
    ]) {
      await view({ path: "/", referrer });
    }
    expect(await pages()).toMatchObject([{ views: 4 }]);
    expect(await referrers()).toEqual([]);
  });

  it("stores a day, a page or a domain, and a number: nothing about a visitor", async () => {
    const { rows } = await execute(sql`
      SELECT "table_name" || '.' || "column_name" || ': ' || "data_type" AS "column"
      FROM information_schema.columns
      WHERE "table_name" IN ('analytics_page_views', 'analytics_referrers')
      ORDER BY "table_name", "ordinal_position"`);
    expect(rows.map(({ column }) => column)).toEqual([
      "analytics_page_views.tenant_id: integer",
      "analytics_page_views.day: date",
      "analytics_page_views.path: text",
      "analytics_page_views.views: integer",
      "analytics_referrers.tenant_id: integer",
      "analytics_referrers.day: date",
      "analytics_referrers.domain: text",
      "analytics_referrers.views: integer",
    ]);
  });
});

describe("what is not counted", () => {
  it.each<[string, unknown, Call]>([
    ["an unknown page", { path: "/page-inventee" }, {}],
    ["an account page", { path: "/compte" }, {}],
    ["a missing Origin", { path: "/" }, { headers: { origin: null } }],
    ["another Origin", { path: "/" }, { headers: { origin: "https://exemple.fr" } }],
    ["the other site's Origin", { path: "/" }, { headers: { origin: ORIGINS.careerboost } }],
    ["a robot", { path: "/" }, { headers: { "user-agent": "Googlebot/2.1" } }],
    ["a caller without user agent", { path: "/" }, { headers: { "user-agent": null } }],
    ["a message that is not JSON", null, { raw: "path=/" }],
    ["a JSON null", null, {}],
    ["a message too big", { path: "/", filler: "x".repeat(2000) }, {}],
  ])("%s", async (_name, body, call) => {
    await view(body, call);
    expect(await pages()).toEqual([]);
    expect(await referrers()).toEqual([]);
  });

  it("anything while the site's switch is off, on that site only", async () => {
    await measure("upwilling", false);
    try {
      await view({ path: "/", referrer: "annuaire.exemple.fr" });
      await view({ path: "/" }, { site: "careerboost" });
    } finally {
      await measure("upwilling", true);
    }
    expect(await pages()).toMatchObject([{ tenant_id: tenantId.careerboost, views: 1 }]);
    expect(await referrers()).toEqual([]);
  });

  it("views past the site's limit per minute", async () => {
    for (let sent = 0; sent < MAX_VIEWS_PER_MINUTE + 20; sent += 50) {
      await Promise.all(Array.from({ length: 50 }, () => view({ path: "/" })));
    }
    expect(await pages()).toMatchObject([{ views: MAX_VIEWS_PER_MINUTE }]);
  });
});

describe("limits and failures", () => {
  it("counts new domains together once the day has enough of them", async () => {
    const add = (domain: string) => countReferrer(payload, tenantId.upwilling, domain, now, 2);
    for (const domain of ["un.fr", "deux.fr", "trois.fr", "quatre.fr", "un.fr"]) {
      await add(domain);
    }
    expect(await referrers()).toEqual([
      { domain: "deux.fr", views: 1 },
      { domain: "other", views: 2 },
      { domain: "un.fr", views: 2 },
    ]);
  });

  it("answers the same when the database refuses, and logs neither page, referrer nor visitor", async () => {
    const warn = vi.spyOn(getLogger(), "warn");
    await execute(sql`ALTER TABLE "analytics_page_views" RENAME TO "analytics_page_views_broken"`);
    try {
      await view(
        { path: "/contact", referrer: "annuaire.exemple.fr" },
        { headers: { "x-real-ip": "192.0.2.7" } },
      );
    } finally {
      await execute(
        sql`ALTER TABLE "analytics_page_views_broken" RENAME TO "analytics_page_views"`,
      );
    }
    expect(warn).toHaveBeenCalledTimes(1);
    const line = JSON.stringify(warn.mock.calls[0]);
    warn.mockRestore();
    expect(line).toContain("analytics.pageView");
    // 42P01: the table does not exist.
    expect(line).toContain("42P01");
    expect(line).not.toMatch(/contact|annuaire|192\.0\.2|Mozilla/);
  });

  it("deletes the numbers older than 13 months, and keeps the rest", async () => {
    for (const day of ["2026-04-14", "2026-04-15"]) {
      const then = new Date(`${day}T10:00:00Z`);
      await countPageView(payload, tenantId.upwilling, "/", then);
      await countReferrer(payload, tenantId.careerboost, "annuaire.exemple.fr", then);
    }
    const today = new Date("2027-05-15T03:00:00Z");
    expect(await deleteOldPageCounters(payload, today)).toBe(2);
    expect(await pages()).toMatchObject([{ day: "2026-04-15" }]);
    expect(await referrers()).toHaveLength(1);
    expect(await deleteOldPageCounters(payload, today)).toBe(0);
  });
});
