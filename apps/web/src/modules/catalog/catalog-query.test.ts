import { describe, expect, it } from "vitest";

import { catalogHref, NO_FILTERS, parseCatalogQuery } from "./catalog-query";
import { FORMATS, LEVELS, THEMES } from "./definitions";

describe("catalogue address", () => {
  it("shows everything, first page, without parameters", () => {
    expect(parseCatalogQuery({})).toEqual({
      filters: NO_FILTERS,
      page: 1,
      hasIgnoredValues: false,
    });
  });

  it("reads every known filter and the page", () => {
    expect(
      parseCatalogQuery({
        theme: "linux-embarque",
        niveau: "debutant",
        format: "presentiel",
        page: "2",
      }),
    ).toEqual({
      filters: { theme: "embeddedLinux", level: "beginner", format: "onSite" },
      page: 2,
      hasIgnoredValues: false,
    });
  });

  it("takes the empty values of the filter form as no filter, not as a mistake", () => {
    expect(parseCatalogQuery({ theme: "", niveau: "", format: "", page: "" })).toEqual({
      filters: NO_FILTERS,
      page: 1,
      hasIgnoredValues: false,
    });
  });

  it.each([
    ["an unknown theme", { theme: "cuisine" }],
    ["a stored value instead of the public one", { theme: "embeddedLinux" }],
    ["a repeated parameter", { niveau: ["debutant", "avance"] }],
    ["an inherited property name", { format: "constructor" }],
    ["page zero", { page: "0" }],
    ["a negative page", { page: "-1" }],
    ["a decimal page", { page: "1.5" }],
    ["a page in another notation", { page: "1e3" }],
    ["a page that is too long", { page: "99999" }],
    ["a page that is text", { page: "1; DROP TABLE" }],
    ["a repeated page", { page: ["1", "2"] }],
  ])("ignores %s and says so", (_label, params) => {
    expect(parseCatalogQuery(params)).toEqual({
      filters: NO_FILTERS,
      page: 1,
      hasIgnoredValues: true,
    });
  });

  it("keeps the valid filters next to an invalid one", () => {
    const query = parseCatalogQuery({ theme: "temps-reel", niveau: "expert" });
    expect(query.filters).toEqual({ ...NO_FILTERS, theme: "realTime" });
    expect(query.hasIgnoredValues).toBe(true);
  });

  it("does not mind parameters of other tools", () => {
    expect(parseCatalogQuery({ utm_source: "x" }).hasIgnoredValues).toBe(false);
  });

  it("writes one address per result, and reads it back", () => {
    expect(catalogHref(NO_FILTERS)).toBe("/formations");
    expect(catalogHref(NO_FILTERS, 2)).toBe("/formations?page=2");
    const filters = { theme: "buildSystems", level: "advanced", format: "hybrid" } as const;
    const href = catalogHref(filters, 3);
    expect(href).toBe("/formations?theme=yocto-buildroot&niveau=avance&format=hybride&page=3");
    const params = Object.fromEntries(new URL(href, "http://x.test").searchParams);
    expect(parseCatalogQuery(params)).toEqual({ filters, page: 3, hasIgnoredValues: false });
  });

  it.each([
    ["themes", THEMES],
    ["levels", LEVELS],
    ["formats", FORMATS],
  ])("has no duplicate among the %s", (_label, choices) => {
    for (const key of ["value", "urlValue", "label"] as const) {
      expect(new Set(choices.map((choice) => choice[key])).size).toBe(choices.length);
    }
  });
});
