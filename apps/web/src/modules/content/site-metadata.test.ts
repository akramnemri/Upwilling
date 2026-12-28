import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { TENANT_SLUGS, type HostTarget, type TenantSlug } from "../core";
import { isIndexable } from "./indexing";
import { buildRouteMetadata, buildSiteMetadata, siteOrigin, type SiteRequest } from "./site-metadata";
import { UNDER_CONSTRUCTION } from "./under-construction";

const UPWILLING: HostTarget = { kind: "site", tenant: "upwilling" };
const CAREERBOOST: HostTarget = { kind: "site", tenant: "careerboost" };
const ADMIN: HostTarget = { kind: "admin" };
const PUBLIC_DIR = join(import.meta.dirname, "../../../public");

describe("isIndexable", () => {
  it("allows indexing only for a public site in production", () => {
    expect(isIndexable(UPWILLING, "production")).toBe(true);
    expect(isIndexable(CAREERBOOST, "production")).toBe(true);
  });

  it("refuses recette and local, whatever the host", () => {
    for (const deployEnv of ["recette", "local"] as const) {
      expect(isIndexable(UPWILLING, deployEnv)).toBe(false);
      expect(isIndexable(CAREERBOOST, deployEnv)).toBe(false);
    }
  });

  it("refuses the admin and hooks hosts and unknown hosts, even in production", () => {
    expect(isIndexable(ADMIN, "production")).toBe(false);
    expect(isIndexable({ kind: "hooks" }, "production")).toBe(false);
    expect(isIndexable(null, "production")).toBe(false);
  });
});

const request = (tenant: TenantSlug, indexable = false): SiteRequest => ({
  target: { kind: "site", tenant },
  origin: `https://${tenant}.example.test`,
  indexable,
});

describe("buildSiteMetadata", () => {
  it("uses the brand of the host for title, description and Open Graph", () => {
    const metadata = buildSiteMetadata(request("careerboost"));
    expect(metadata.title).toBe("UpWilling Career Boost — Association");
    expect(metadata.description).toBe(UNDER_CONSTRUCTION.careerboost.description);
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      locale: "fr_FR",
      siteName: "UpWilling Career Boost",
      images: [{ url: "/brands/careerboost/og.png" }],
    });
    expect(metadata.metadataBase?.toString()).toBe("https://careerboost.example.test/");
  });

  it("never mixes brands: the academy host gets the academy title", () => {
    const metadata = buildSiteMetadata(request("upwilling"));
    expect(metadata.title).toBe("UpWilling — Centre de formation");
    expect(JSON.stringify(metadata)).not.toContain("Career Boost");
  });

  it("follows the request's indexing rule, and never indexes a host without a site", () => {
    expect(buildSiteMetadata(request("upwilling")).robots).toEqual({ index: false, follow: false });
    expect(buildSiteMetadata(request("upwilling", true)).robots).toEqual({
      index: true,
      follow: true,
    });
    expect(buildSiteMetadata(null).robots).toEqual({ index: false, follow: false });
  });
});

describe("buildRouteMetadata", () => {
  const page = { title: "Contact", path: "/contact" };

  it("names the page and gives its one official address", () => {
    const metadata = buildRouteMetadata(request("upwilling", true), page);
    expect(metadata.title).toBe("Contact — UpWilling");
    expect(metadata.alternates).toEqual({ canonical: "/contact" });
    expect(metadata.openGraph).toMatchObject({ title: metadata.title, url: "/contact" });
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });

  it("can keep one page out of search engines, never put one in", () => {
    const off = { index: false, follow: false };
    expect(buildRouteMetadata(request("upwilling", true), { ...page, indexed: false }).robots).toEqual(off);
    expect(buildRouteMetadata(request("upwilling"), { ...page, indexed: true }).robots).toEqual(off);
  });
});

describe("siteOrigin", () => {
  it("keeps the address in use locally, with its port", () => {
    const local = { DEPLOY_ENV: "local" } as const;
    expect(siteOrigin("upwilling", "upwilling.localhost:3100", local)).toBe(
      "http://upwilling.localhost:3100",
    );
    expect(siteOrigin("upwilling", "upwilling.localhost", local)).toBe("http://upwilling.localhost");
    expect(siteOrigin("upwilling", null, local)).toBeNull();
    expect(siteOrigin("upwilling", "evil.example/path", local)).toBeNull();
  });

  it("uses the configured address elsewhere, whatever the Host says", () => {
    const env = {
      DEPLOY_ENV: "recette",
      SITE_URL_CAREERBOOST: "https://recette.example.test:8443",
    } as const;
    expect(siteOrigin("careerboost", "careerboost.upwilling.fr", env)).toBe(
      "https://recette.example.test:8443",
    );
  });
});

describe("UNDER_CONSTRUCTION content", () => {
  for (const tenant of TENANT_SLUGS) {
    const content = UNDER_CONSTRUCTION[tenant];

    it(`${tenant}: every referenced file exists in public/`, () => {
      const files = [content.icon.src, content.appleIcon, content.logo?.src, content.ogImage.src];
      for (const file of files.filter((value) => value !== null && value !== undefined)) {
        expect(existsSync(join(PUBLIC_DIR, file)), file).toBe(true);
      }
    });

    it(`${tenant}: the contact address is either missing or an organization address`, () => {
      // Until the PO gives it, the page says "bientôt disponible". Never a personal address.
      if (content.contactEmail !== null) {
        expect(content.contactEmail).toMatch(/^[a-z0-9.-]+@upwilling\.fr$/);
      }
    });
  }
});
