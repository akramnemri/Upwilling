import { describe, expect, it } from "vitest";

import { adminUrl, siteUrl } from "./site-url";

describe("siteUrl", () => {
  it("uses the configured address of the requested site", () => {
    const env = {
      DEPLOY_ENV: "recette",
      SITE_URL_UPWILLING: "https://upwilling-recette.example.test",
      SITE_URL_CAREERBOOST: "https://careerboost-recette.example.test",
    } as const;
    expect(siteUrl("upwilling", env)).toBe("https://upwilling-recette.example.test");
    expect(siteUrl("careerboost", env)).toBe("https://careerboost-recette.example.test");
  });

  it("falls back to the *.localhost address locally only", () => {
    expect(siteUrl("careerboost", { DEPLOY_ENV: "local" })).toBe(
      "http://careerboost.localhost:3000",
    );
    expect(() => siteUrl("upwilling", { DEPLOY_ENV: "production" })).toThrow(
      /SITE_URL_UPWILLING is not set/,
    );
  });
});

describe("adminUrl", () => {
  it("uses the configured address, falls back to admin.localhost locally only", () => {
    expect(
      adminUrl({ DEPLOY_ENV: "recette", ADMIN_URL: "https://admin-recette.example.test" }),
    ).toBe("https://admin-recette.example.test");
    expect(adminUrl({ DEPLOY_ENV: "local" })).toBe("http://admin.localhost:3000");
    expect(() => adminUrl({ DEPLOY_ENV: "production" })).toThrow(/ADMIN_URL is not set/);
  });
});
