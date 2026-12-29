import { beforeEach, describe, expect, it, vi } from "vitest";

// The database is replaced: these tests cover the cache options and what a failed read means (plan D5).
const find = vi.hoisted(() => vi.fn());
const cacheCalls = vi.hoisted(
  () => [] as { keyParts: string[]; options: { tags: string[]; revalidate: number } }[],
);
vi.mock("../../../lib/payload-client", () => ({
  getPayloadClient: () => Promise.resolve({ find }),
}));
vi.mock("../tenancy/tenant-records", () => ({ findTenantId: () => Promise.resolve(7) }));
vi.mock("../../../lib/logger", () => ({ getLogger: () => ({ error: vi.fn() }) }));
vi.mock("next/cache", () => ({
  unstable_cache:
    (
      fn: () => Promise<unknown>,
      keyParts: string[],
      options: { tags: string[]; revalidate: number },
    ) =>
    () => {
      cacheCalls.push({ keyParts, options });
      return fn();
    },
}));

const { currentSiteFeatures, getSiteFeatures, SITE_FEATURES_TTL_SECONDS } =
  await import("./site-features");

beforeEach(() => {
  find.mockReset();
  cacheCalls.length = 0;
});

describe("getSiteFeatures (cached, Task 3.5c)", () => {
  it("reads the site's settings as a visitor and caches them under the settings tag", async () => {
    find.mockResolvedValue({ docs: [{ features: { signUp: false, demoSection: true } }] });
    expect(await getSiteFeatures("careerboost")).toEqual({
      signUp: false,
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
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: "site-settings",
        where: { tenant: { equals: 7 } },
        overrideAccess: false,
      }),
    );
    expect(cacheCalls).toEqual([
      {
        keyParts: ["core:site-features", "careerboost"],
        options: {
          tags: ["careerboost:site-settings:settings"],
          revalidate: SITE_FEATURES_TTL_SECONDS,
        },
      },
    ]);
  });

  it("gives every switch its default when the database cannot be read", async () => {
    find.mockRejectedValue(new Error("database down"));
    expect(await getSiteFeatures("upwilling")).toEqual({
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

describe("currentSiteFeatures (server actions)", () => {
  it("reads the database without the cache", async () => {
    find.mockResolvedValue({ docs: [{ features: { signUp: false } }] });
    expect(await currentSiteFeatures("upwilling")).toEqual({
      signUp: false,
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
    expect(cacheCalls).toEqual([]);
  });

  it("gives every switch its default when the database cannot be read", async () => {
    find.mockRejectedValue(new Error("database down"));
    expect(await currentSiteFeatures("upwilling")).toEqual({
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
