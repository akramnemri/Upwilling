import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  HOME_PAGE_SLUG,
  isSafeHref,
  PAGE_SLUG_MAX_LENGTH,
  pagePreviewPath,
  pageSlugProblem,
} from "./page-rules";

describe("page addresses", () => {
  it.each(["a-propos", "page2", HOME_PAGE_SLUG])("accepts %s", (slug) => {
    expect(pageSlugProblem(slug)).toBeNull();
  });

  it.each([
    "",
    "À propos",
    "a--b",
    "-a",
    "a/b",
    "A",
    undefined,
    "a".repeat(PAGE_SLUG_MAX_LENGTH + 1),
  ])("refuses %j", (slug) => {
    expect(pageSlugProblem(slug)).not.toBeNull();
  });

  it.each([
    "compte",
    "admin",
    "api",
    "dev",
    "apercu",
    "brands",
    "actualites",
    "contact",
    "formations",
  ])("keeps /%s for the application", (slug) => {
    expect(pageSlugProblem(slug)).toContain("réservée");
  });

  it("reserves every address the application or its public files already use", () => {
    const srcApp = fileURLToPath(new URL("../../app", import.meta.url));
    const folders = [
      srcApp,
      ...readdirSync(srcApp)
        .filter((name) => name.startsWith("("))
        .map((name) => `${srcApp}/${name}`),
      fileURLToPath(new URL("../../../public", import.meta.url)),
    ].filter((folder) => existsSync(folder));
    const taken = folders
      .flatMap((folder) => readdirSync(folder, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && /^[a-z]/.test(entry.name))
      .map((entry) => entry.name);
    expect(taken).toEqual(expect.arrayContaining(["compte", "apercu", "admin", "api", "brands"]));
    expect(taken.filter((name) => pageSlugProblem(name) === null)).toEqual([]);
  });
});

describe("links written by editors", () => {
  it.each([
    "/",
    "/a-propos",
    "/a-propos#equipe",
    "#contact",
    "https://example.test/page?x=1",
    "mailto:contact@example.test",
    "tel:+33100000000",
  ])("accepts %s", (href) => {
    expect(isSafeHref(href)).toBe(true);
  });

  it.each([
    "javascript:alert(1)",
    " javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,x",
    "//evil.example",
    "/\\evil.example",
    "https:evil",
    "a-propos",
    "",
    null,
  ])("refuses %j", (href) => {
    expect(isSafeHref(href)).toBe(false);
  });
});

it("builds a preview address once the page has an id", () => {
  expect(pagePreviewPath(12)).toBe("/apercu/12");
  expect(pagePreviewPath(undefined)).toBeNull();
});
