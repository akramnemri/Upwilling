import { describe, expect, it } from "vitest";

import type { Page } from "../../payload-types";
import { TENANT_SLUGS } from "../core";
import { buildSiteChrome } from "./site-chrome";

const DATES = { createdAt: "2026-12-28T00:00:00.000Z", updatedAt: "2026-12-28T00:00:00.000Z" };
const page = (slug: string): Page => ({ id: 1, title: "Page", slug, ...DATES });

describe("site header and footer", () => {
  it.each(TENANT_SLUGS)(
    "%s: links to real addresses until its navigation is filled in",
    (tenant) => {
      const chrome = buildSiteChrome(tenant, null, null);
      const links = [
        ...chrome.items,
        chrome.cta,
        ...chrome.footer.columns.flatMap((column) => column.links),
      ];
      expect(links.length).toBeGreaterThan(2);
      expect(links.filter((link) => !link?.href.startsWith("/"))).toEqual([]);
      expect(buildSiteChrome(tenant, { items: [], footerColumns: [] }, null)).toEqual(chrome);
    },
  );

  it("offers the news, the academy's blog included (AC-14), in both default menus", () => {
    for (const tenant of TENANT_SLUGS) {
      const { items } = buildSiteChrome(tenant, null, null);
      expect(items).toContainEqual({ label: "Actualités", href: "/actualites" });
    }
  });

  it("follows the chosen page, and `/` for the home page", () => {
    const { items } = buildSiteChrome(
      "upwilling",
      {
        items: [
          { label: "Accueil", page: page("accueil") },
          { label: "Qui sommes-nous", page: page("a-propos") },
          { label: "Partenaire", href: "https://example.test" },
        ],
      },
      null,
    );
    expect(items.map(({ href }) => href)).toEqual(["/", "/a-propos", "https://example.test"]);
  });

  it("leaves out links to pages visitors cannot read, and the columns this empties", () => {
    const hidden = { label: "Brouillon", page: 12 };
    const chrome = buildSiteChrome(
      "upwilling",
      {
        items: [hidden, { label: "Contact", href: "/contact" }],
        button: hidden,
        footerColumns: [{ title: "Vide", links: [hidden] }],
      },
      null,
    );
    expect(chrome.items).toEqual([{ label: "Contact", href: "/contact" }]);
    expect(chrome.cta).toBeNull();
    expect(chrome.footer.columns).toEqual([]);
  });
});
