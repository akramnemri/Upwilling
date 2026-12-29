import { getPayload, type Payload } from "payload";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { SEED_STAFF, seed } from "../../scripts/seed-data";
import {
  currentSiteFeatures,
  findSiteFeatures,
} from "../../src/modules/core/features/site-features";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";

// Per-site kill switches (Task 3.5c): stored in each site's settings, editable by that site's managers, read per
// site. The worker's HTTP call is not under test here (revalidation.test.ts covers it).
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
const staff = {} as Record<Site, ActingUser>;

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  for (const site of ["upwilling", "careerboost"] as const) {
    const tenant = (
      await payload.find({
        collection: "tenants",
        where: { slug: { equals: site } },
        depth: 0,
        overrideAccess: true,
      })
    ).docs[0];
    const settings = (
      await payload.find({
        collection: "site-settings",
        where: { tenant: { equals: tenant?.id } },
        depth: 0,
        overrideAccess: true,
      })
    ).docs[0];
    const user = (
      await payload.find({
        collection: "users",
        where: { email: { equals: SEED_STAFF[site].email } },
        depth: 0,
        overrideAccess: true,
      })
    ).docs[0];
    if (tenant === undefined || settings === undefined || user === undefined) {
      throw new Error(`seed data of ${site} is missing`);
    }
    tenantId[site] = tenant.id;
    settingsId[site] = settings.id;
    staff[site] = { ...user, collection: "users" };
  }
}, 120_000);

const setFeatures = (site: Site, features: Record<string, boolean>, user: ActingUser) =>
  payload.update({
    collection: "site-settings",
    id: settingsId[site],
    data: { features },
    overrideAccess: false,
    user,
  });

describe("per-site kill switches", () => {
  it("have their default for a site whose settings never mentioned them", async () => {
    for (const site of ["upwilling", "careerboost"] as const) {
      expect(await findSiteFeatures(site)).toEqual({
        signUp: true,
        demoSection: true,
        forms: true,
        seatBooking: true,
        audienceMeasurement: false,
        membership: false,
        donations: false,
        companyOrders: false,
        bankTransfers: false,
        onlineCourses: false,
      });
    }
  });

  it("can be turned off by the site's manager, for that site only, and on again", async () => {
    await setFeatures("upwilling", { signUp: false, demoSection: false }, staff.upwilling);
    expect(await findSiteFeatures("upwilling")).toEqual({
      signUp: false,
      demoSection: false,
      forms: true,
      seatBooking: true,
      audienceMeasurement: false,
      membership: false,
      donations: false,
      companyOrders: false,
      bankTransfers: false,
      onlineCourses: false,
    });
    expect(await currentSiteFeatures("upwilling")).toEqual({
      signUp: false,
      demoSection: false,
      forms: true,
      seatBooking: true,
      audienceMeasurement: false,
      membership: false,
      donations: false,
      companyOrders: false,
      bankTransfers: false,
      onlineCourses: false,
    });
    expect(await findSiteFeatures("careerboost")).toEqual({
      signUp: true,
      demoSection: true,
      forms: true,
      seatBooking: true,
      audienceMeasurement: false,
      membership: false,
      donations: false,
      companyOrders: false,
      bankTransfers: false,
      onlineCourses: false,
    });

    await setFeatures("upwilling", { signUp: true, demoSection: true }, staff.upwilling);
    expect(await findSiteFeatures("upwilling")).toEqual({
      signUp: true,
      demoSection: true,
      forms: true,
      seatBooking: true,
      audienceMeasurement: false,
      membership: false,
      donations: false,
      companyOrders: false,
      bankTransfers: false,
      onlineCourses: false,
    });
  });

  it("queue the site's settings tag, which the cached reads of its pages carry", async () => {
    await setFeatures("upwilling", { demoSection: false }, staff.upwilling);
    const jobs = await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "revalidate" } },
      depth: 0,
      overrideAccess: true,
    });
    expect(jobs.docs.map((job) => job.input)).toContainEqual({
      site: "upwilling",
      tags: ["upwilling:site-settings:settings"],
    });
    await setFeatures("upwilling", { demoSection: true }, staff.upwilling);
  });

  it("cannot be changed by an editor, nor by the other site's manager", async () => {
    await expect(
      setFeatures("careerboost", { signUp: false }, staff.careerboost),
    ).rejects.toThrow();
    await expect(setFeatures("careerboost", { signUp: false }, staff.upwilling)).rejects.toThrow();
    expect(await findSiteFeatures("careerboost")).toEqual({
      signUp: true,
      demoSection: true,
      forms: true,
      seatBooking: true,
      audienceMeasurement: false,
      membership: false,
      donations: false,
      companyOrders: false,
      bankTransfers: false,
      onlineCourses: false,
    });
  });

  it("have their default when a site has no settings document", async () => {
    // Recette never ran the seed: a site may have no settings. Deleted as the system (visitors and staff cannot).
    await payload.delete({
      collection: "site-settings",
      id: settingsId.careerboost,
      overrideAccess: true,
    });
    expect(await findSiteFeatures("careerboost")).toEqual({
      signUp: true,
      demoSection: true,
      forms: true,
      seatBooking: true,
      audienceMeasurement: false,
      membership: false,
      donations: false,
      companyOrders: false,
      bankTransfers: false,
      onlineCourses: false,
    });
    expect(await currentSiteFeatures("careerboost")).toEqual({
      signUp: true,
      demoSection: true,
      forms: true,
      seatBooking: true,
      audienceMeasurement: false,
      membership: false,
      donations: false,
      companyOrders: false,
      bankTransfers: false,
      onlineCourses: false,
    });
  });
});
