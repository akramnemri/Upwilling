import { beforeEach, describe, expect, it, vi } from "vitest";

import { FEATURE_DEFAULTS } from "../modules/core/features/definitions";
import { listSitemapEntries, listVisitorPaths } from "./public-paths";

// Which addresses exist on each site: the sitemap's, and those whose views are counted (Tasks 5.2, 5.8b). The lists read
// from the database are replaced; they have their own tests.
const site = vi.hoisted(() => ({ membership: false }));

vi.mock("../modules/content/server", () => ({
  listSitemapPages: () => Promise.resolve([{ path: "/", updatedAt: "2027-01-01T00:00:00.000Z" }]),
  listNewsPaths: () => Promise.resolve([]),
}));
vi.mock("../modules/catalog/server", () => ({ listCatalogPaths: () => Promise.resolve([]) }));
vi.mock("../modules/core/server", () => ({
  getSiteFeatures: () => Promise.resolve({ ...FEATURE_DEFAULTS, membership: site.membership }),
}));

beforeEach(() => {
  site.membership = false;
});

const sitemap = async (tenant: "upwilling" | "careerboost") =>
  (await listSitemapEntries(tenant)).map(({ path }) => path);

describe("public paths", () => {
  it.each([
    [true, ["/", "/contact", "/benevolat", "/adhesion", "/documents"]],
    [false, ["/", "/contact", "/benevolat", "/documents"]],
  ])("association, membership open: %s", async (open, expected) => {
    site.membership = open;
    expect((await sitemap("careerboost")).sort()).toEqual([...expected].sort());
    const counted = await listVisitorPaths("careerboost");
    expect(counted.has("/adhesion")).toBe(open);
    expect(counted.has("/documents")).toBe(true);
    // Each document is a file, not a page.
    expect(counted.has("/documents/1")).toBe(false);
  });

  it("the academy has neither, even with the switch on", async () => {
    site.membership = true;
    const counted = await listVisitorPaths("upwilling");
    expect(counted.has("/adhesion")).toBe(false);
    expect(counted.has("/documents")).toBe(false);
  });

  it("legal templates and an empty news list are counted, but not in the sitemap", async () => {
    const counted = await listVisitorPaths("careerboost");
    const listed = await sitemap("careerboost");
    for (const path of ["/confidentialite", "/actualites"]) {
      expect(counted.has(path), path).toBe(true);
      expect(listed, path).not.toContain(path);
    }
  });
});
