import { describe, expect, it } from "vitest";

import { TENANT_SLUGS } from "../core";
import { LEGAL_PAGE_SLUGS, legalEntityLine, legalTemplate } from "./legal-pages";
import { pageSlugProblem } from "./page-rules";

describe("legal pages", () => {
  it("can be replaced by a page of the site", () => {
    expect(LEGAL_PAGE_SLUGS.map(pageSlugProblem)).toEqual([null, null, null]);
  });

  it("invents nothing: without settings, every line is a placeholder", () => {
    for (const tenant of TENANT_SLUGS) {
      for (const slug of LEGAL_PAGE_SLUGS) {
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
