import { describe, expect, it } from "vitest";

import type { Page } from "../../payload-types";
import { buildPageMetadata } from "./page-metadata";

const DATES = { createdAt: "2026-12-28T00:00:00.000Z", updatedAt: "2026-12-28T00:00:00.000Z" };
const PAGE: Page = { id: 1, title: "À propos", slug: "a-propos", ...DATES };
const request = {
  target: { kind: "site", tenant: "careerboost" },
  origin: "https://careerboost.upwilling.fr",
  indexable: true,
} as const;

describe("buildPageMetadata", () => {
  it("falls back to the page's title and the site's description and image", () => {
    const metadata = buildPageMetadata(PAGE, request);
    expect(metadata.title).toMatch(/^À propos — .+/);
    expect(metadata.description).toBeTruthy();
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.openGraph).toMatchObject({ title: metadata.title, locale: "fr_FR" });
  });

  it("uses the SEO tab when it is filled, with the sharing size of the image", () => {
    const metadata = buildPageMetadata(
      {
        ...PAGE,
        seo: {
          title: "Titre SEO",
          description: "Description SEO",
          image: {
            id: 2,
            alt: "Image",
            url: "/api/media/file/a.png",
            sizes: { share: { url: "/api/media/file/a-1200x630.jpg", width: 1200, height: 630 } },
            ...DATES,
          },
        },
      },
      request,
    );
    expect(metadata.title).toBe("Titre SEO");
    expect(String(metadata.metadataBase)).toBe("https://careerboost.upwilling.fr/");
    expect(metadata.openGraph).toMatchObject({
      title: "Titre SEO",
      description: "Description SEO",
      images: [{ url: "/api/media/file/a-1200x630.jpg", width: 1200, height: 630, alt: "Image" }],
    });
  });

  it("gives the home page the address `/`", () => {
    const canonical = (slug: string) => buildPageMetadata({ ...PAGE, slug }, request).alternates;
    expect(canonical("accueil")).toEqual({ canonical: "/" });
    expect(canonical("a-propos")).toEqual({ canonical: "/a-propos" });
  });

  it("ignores an image that is only an id (not readable)", () => {
    const metadata = buildPageMetadata({ ...PAGE, seo: { image: 2 } }, request);
    expect(JSON.stringify(metadata.openGraph)).not.toContain("/api/media");
  });
});
