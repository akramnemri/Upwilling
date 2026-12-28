import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import {
  findAudienceReport,
  findReportSites,
} from "../../src/modules/analytics/services/audience-report";
import { countPageView, countReferrer } from "../../src/modules/analytics/services/page-counters";
import config from "../../src/payload.config";
import { findActingUser, loadSiteIds, type Site } from "./support";

// The audience report (Task 5.8b) against a real database: who may read which site, and what one month adds up to.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

const slugs = async (user: Parameters<typeof findReportSites>[1]) =>
  (await findReportSites(payload, user)).map(({ slug }) => slug).sort();

describe("who reads it", () => {
  it("super admins read both sites, managers only those they manage", async () => {
    expect(await slugs(await findActingUser(payload, SEED_ADMIN.email))).toEqual([
      "careerboost",
      "upwilling",
    ]);
    const email = "responsable.audience@example.test";
    await payload.create({
      collection: "users",
      data: {
        email,
        password: "synthetic-password-1",
        roles: ["staff"],
        // Editor of the other site: that one's figures stay closed.
        tenants: [
          { tenant: tenantId.upwilling, role: "manager" },
          { tenant: tenantId.careerboost, role: "editor" },
        ],
        _verified: true,
      },
      overrideAccess: true,
    });
    expect(await slugs(await findActingUser(payload, email))).toEqual(["upwilling"]);
  });

  it("editors, trainers, public accounts and visitors read none", async () => {
    // The association's staff account is an editor in the seed.
    for (const { email } of [SEED_STAFF.careerboost, SEED_TRAINER, SEED_PUBLIC]) {
      expect(await slugs(await findActingUser(payload, email)), email).toEqual([]);
    }
    expect(await slugs(null)).toEqual([]);
  });
});

describe("what it shows", () => {
  it("adds up one month of one site, then rounds", async () => {
    const add = async (site: Site, path: string, day: string, times: number) => {
      for (let index = 0; index < times; index += 1) {
        await countPageView(payload, tenantId[site], path, new Date(`${day}T10:00:00Z`));
      }
    };
    // 8 + 8 = 16: rounded after the sum, not before.
    await add("upwilling", "/", "2027-06-01", 8);
    await add("upwilling", "/", "2027-06-30", 8);
    await add("upwilling", "/contact", "2027-06-15", 3);
    await add("upwilling", "/", "2027-05-31", 5);
    await add("upwilling", "/", "2027-07-01", 5);
    await add("careerboost", "/", "2027-06-15", 20);
    for (let index = 0; index < 12; index += 1) {
      await countReferrer(
        payload,
        tenantId.upwilling,
        "annuaire.exemple.fr",
        new Date("2027-06-10T10:00:00Z"),
      );
    }
    const site = { id: tenantId.upwilling, name: "Site", slug: "upwilling" as const };
    expect(await findAudienceReport(payload, site, "2027-06")).toEqual({
      pages: {
        lines: [
          { name: "/", views: 20 },
          { name: "/contact", views: null },
        ],
        total: 20,
        hidden: 0,
      },
      referrers: {
        lines: [{ name: "annuaire.exemple.fr", views: 10 }],
        total: 10,
        hidden: 0,
      },
    });
    expect((await findAudienceReport(payload, site, "2027-04")).pages.lines).toEqual([]);
  });
});
