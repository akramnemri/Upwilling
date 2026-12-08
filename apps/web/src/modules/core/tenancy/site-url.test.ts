import { describe, expect, it } from "vitest";

import { siteUrl } from "./site-url";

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
