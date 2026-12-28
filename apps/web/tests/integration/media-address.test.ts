import { getPayload, type Payload } from "payload";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { seed } from "../../scripts/seed-data";
import { pdfFile } from "../../scripts/seed-documents";
import type { Site } from "./support";
import { loadSiteIds } from "./support";

// A site container whose images come from the public bucket (Task 5.9, ADR-008), against a real database. No bucket is
// contacted: only the addresses matter here.
const ORIGIN = "https://media.example.test";
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

let payload: Payload;
const tenantId = {} as Record<Site, number>;

beforeAll(async () => {
  vi.stubEnv("APP_ROLE", "web");
  vi.stubEnv("SITE", "careerboost");
  vi.stubEnv("MEDIA_PUBLIC_URL", ORIGIN);
  // Imported here: the configuration reads the environment when it loads.
  const { default: config } = await import("../../src/payload.config");
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, {} as Record<Site, number>);
});

afterAll(async () => {
  await payload.destroy();
  vi.unstubAllEnvs();
});

describe("MEDIA_PUBLIC_URL", () => {
  it("gives an image and its sizes an address on the bucket, also inside a page or an article", async () => {
    const data = await sharp({
      create: { width: 1600, height: 900, channels: 3, background: "#336699" },
    })
      .png()
      .toBuffer();
    const { id } = await payload.create({
      collection: "media",
      data: { alt: "Image synthétique", tenant: tenantId.careerboost },
      file: { name: "adresse publique.png", data, mimetype: "image/png", size: data.length },
      overrideAccess: true,
    });
    const media = await payload.findByID({ collection: "media", id, overrideAccess: false });
    for (const file of [media, media.sizes?.large, media.sizes?.share]) {
      expect(file?.filename).toBeTruthy();
      expect(file?.url).toBe(`${ORIGIN}/${encodeURIComponent(file?.filename ?? "")}`);
    }

    const { docs } = await payload.find({
      collection: "news",
      where: { image: { exists: true } },
      limit: 1,
      depth: 1,
      overrideAccess: true,
    });
    const image = docs[0]?.image;
    expect(typeof image === "object" && image !== null ? image.url : null).toMatch(
      new RegExp(`^${ORIGIN}/`),
    );
  });

  it("never gives a private file one: every other upload collection keeps Payload's checked address", async () => {
    const uploads = payload.config.collections.filter(({ upload }) => Boolean(upload));
    expect(uploads.map(({ slug }) => slug).sort()).toEqual(["course-files", "documents", "media"]);

    const document = await payload.create({
      collection: "documents",
      data: {
        title: "Document synthétique",
        category: "other",
        documentDate: "2025-03-01T12:00:00.000Z",
        isPublic: true,
        tenant: tenantId.careerboost,
      },
      file: pdfFile("adresse-privee.pdf"),
      overrideAccess: true,
    });
    expect(document.url).toMatch(/^\/api\/documents\/file\//);
    for (const { slug, hooks } of uploads.filter(({ slug }) => slug !== "media")) {
      const read = await Promise.all(
        hooks.afterRead.map((hook) =>
          Promise.resolve(
            hook({ doc: { filename: "x.pdf", url: "/private" } } as Parameters<typeof hook>[0]),
          ),
        ),
      );
      expect(JSON.stringify(read), slug).not.toContain(ORIGIN);
    }
  });
});
