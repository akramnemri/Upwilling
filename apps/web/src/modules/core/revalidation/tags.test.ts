import { describe, expect, it } from "vitest";

import { cacheTag, internalWebHost, parseCacheTag } from "./tags";

describe("cache tags", () => {
  it("round-trips the tags the hooks produce", () => {
    for (const tag of [
      cacheTag("upwilling", "pages", "a-propos"),
      cacheTag("careerboost", "pages", "*"),
      cacheTag("careerboost", "site-settings", "settings"),
      cacheTag("upwilling", "trainings", "linux-embarque"),
      cacheTag("upwilling", "trainer-profiles", "*"),
    ]) {
      expect(parseCacheTag(tag)).not.toBeNull();
    }
    expect(parseCacheTag("upwilling:pages:a-propos")).toEqual({
      tenant: "upwilling",
      collection: "pages",
      key: "a-propos",
    });
  });

  it.each([
    ["an unknown site", "vlab:pages:a-propos"],
    ["an unknown collection", "upwilling:users:1"],
    ["a malformed key", "upwilling:pages:A_Propos"],
    ["an extra part", "upwilling:pages:a-propos:x"],
    ["a missing key", "upwilling:pages"],
    ["an empty key", "upwilling:pages:"],
    ["a key too long", `upwilling:pages:${"a".repeat(121)}`],
    ["Next.js' own path tags", "_N_T_/a-propos"],
  ])("refuses %s", (_label, tag) => {
    expect(parseCacheTag(tag)).toBeNull();
  });

  it("refuses anything that is not a string", () => {
    expect(parseCacheTag(42)).toBeNull();
    expect(parseCacheTag(null)).toBeNull();
    expect(parseCacheTag(["upwilling:pages:a-propos"])).toBeNull();
  });

  it("names each web container by its Compose service", () => {
    expect(internalWebHost("upwilling")).toBe("web-upwilling:3000");
    expect(internalWebHost("careerboost")).toBe("web-careerboost:3000");
  });
});
