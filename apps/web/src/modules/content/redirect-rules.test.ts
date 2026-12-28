import { describe, expect, it } from "vitest";

import {
  normalizeRedirectPath,
  redirectSourceProblem,
  redirectTargetPath,
  redirectTargetProblem,
} from "./redirect-rules";

describe("old addresses", () => {
  it("compares a stored address and a request in one form", () => {
    expect(normalizeRedirectPath("/Équipe/")).toBe("/équipe");
    expect(normalizeRedirectPath("/%C3%A9quipe")).toBe("/équipe");
    expect(normalizeRedirectPath("/blog/2020/article.html")).toBe("/blog/2020/article.html");
  });

  it.each(["ancienne", "/a b", "/a?b=1", "/a#b", "//evil.example", "/%E0%A4%A", "", null, "/a\\b"])(
    "refuses %j",
    (value) => {
      expect(redirectSourceProblem(value)).not.toBeNull();
    },
  );

  it.each(["/", "/admin/x", "/api/users", "/compte/ancien", "/_next/x", "/formations", "/contact"])(
    "keeps %s for the application",
    (value) => {
      expect(redirectSourceProblem(value)).toContain("site lui-même");
    },
  );

  it.each(["/ancienne-page", "/formations/ancienne", "/blog/2020/article.html"])(
    "accepts %s",
    (value) => {
      expect(redirectSourceProblem(value)).toBeNull();
    },
  );
});

describe("new addresses", () => {
  it.each(["/", "/a-propos#equipe", "https://example.test/page?x=1"])("accepts %s", (value) => {
    expect(redirectTargetProblem(value)).toBeNull();
  });

  it.each(["#contact", "mailto:a@example.test", "//evil.example", "javascript:alert(1)", ""])(
    "refuses %j",
    (value) => {
      expect(redirectTargetProblem(value)).not.toBeNull();
    },
  );

  it("knows which page of the site a destination is", () => {
    expect(redirectTargetPath("/A-Propos/?x=1#equipe")).toBe("/a-propos");
    expect(redirectTargetPath("https://example.test/a")).toBeNull();
  });
});
