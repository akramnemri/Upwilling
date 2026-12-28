import { describe, expect, it } from "vitest";

import { TENANT_SLUGS } from "../core";
import {
  isLegalPageSlug,
  legalEntityLine,
  legalLinks,
  legalPageSlugs,
  legalTemplate,
} from "./legal-pages";
import { pageSlugProblem } from "./page-rules";

describe("legal pages", () => {
  it("can be replaced by a page of the site", () => {
    for (const slug of legalPageSlugs("upwilling")) {
      expect(pageSlugProblem(slug), slug).toBeNull();
    }
  });

  it("gives the regulatory pages of a training organization to the academy only (AC-15)", () => {
    const common = ["mentions-legales", "confidentialite", "cookies"];
    const regulatory = [
      "conditions-generales-de-vente",
      "accessibilite-handicap",
      "indicateurs-de-resultats",
    ];
    expect(legalPageSlugs("upwilling")).toEqual([...common, ...regulatory]);
    expect(legalPageSlugs("careerboost")).toEqual(common);
    for (const slug of regulatory) {
      expect(isLegalPageSlug("upwilling", slug), slug).toBe(true);
      expect(isLegalPageSlug("careerboost", slug), slug).toBe(false);
    }
  });

  it("links to every template of the site and to no other", () => {
    for (const tenant of TENANT_SLUGS) {
      expect(legalLinks(tenant).map(({ href }) => href)).toEqual(
        legalPageSlugs(tenant).map((slug) => `/${slug}`),
      );
    }
  });

  it("invents nothing: without settings, every line is a placeholder", () => {
    for (const tenant of TENANT_SLUGS) {
      for (const slug of legalPageSlugs(tenant)) {
        const lines = legalTemplate(slug, tenant, null).sections.flatMap(
          (section) => section.lines,
        );
        expect(lines.filter((line) => !/^\[À compléter : .+\]$/.test(line))).toEqual([]);
      }
    }
  });

  it("shows the details entered in the settings and keeps the gaps visible", () => {
    const line = legalEntityLine("careerboost", {
      entityName: "Association Exemple",
      address: "1 rue de l'Exemple\n00000 Ville",
      legalForm: "  ",
    });
    expect(line).toContain("Association Exemple · [À compléter : forme juridique]");
    expect(line).toContain("1 rue de l'Exemple, 00000 Ville");
  });

  it("asks the training declaration of the academy only", () => {
    expect(legalEntityLine("upwilling", null)).toContain("déclaration d’activité");
    expect(legalEntityLine("careerboost", null)).not.toContain("déclaration d’activité");
  });
});
