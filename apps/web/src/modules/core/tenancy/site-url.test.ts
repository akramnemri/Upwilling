import { describe, expect, it } from "vitest";

import { adminUrl, allowedOrigins, siteUrl } from "./site-url";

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

describe("allowedOrigins", () => {
  it("lists the addresses this container knows, and every local default locally", () => {
    expect(
      allowedOrigins({ DEPLOY_ENV: "recette", SITE_URL_CAREERBOOST: "https://cb.example.test" }),
    ).toEqual(["https://cb.example.test"]);
    expect(
      allowedOrigins({ DEPLOY_ENV: "production", ADMIN_URL: "https://admin.example.test" }),
    ).toEqual(["https://admin.example.test"]);
    expect(allowedOrigins({ DEPLOY_ENV: "local" })).toEqual([
      "http://upwilling.localhost:3000",
      "http://careerboost.localhost:3000",
      "http://admin.localhost:3000",
    ]);
    expect(allowedOrigins({ DEPLOY_ENV: "recette" })).toEqual([]);
  });
});
