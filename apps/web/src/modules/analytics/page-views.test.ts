import { describe, expect, it } from "vitest";

import { cleanPath, countedPath, isObviousBot, referrerDomain } from "./page-views";
import { createMinuteCap } from "./services/minute-cap";

describe("cleanPath", () => {
  it.each([
    ["/", "/"],
    ["/a-propos", "/a-propos"],
    ["/a-propos?utm_source=test&email=personne@example.test", "/a-propos"],
    ["/a-propos#jeton", "/a-propos"],
    ["/comptes-rendus", "/comptes-rendus"],
  ])("%s is counted as %s", (value, expected) => {
    expect(cleanPath(value)).toBe(expected);
  });

  it.each([
    "/compte",
    "/compte/verification?token=synthetique",
    "/dev/demo",
    "/admin",
    "/api/ready",
    "a-propos",
    "https://upwilling.fr/",
    "",
    `/${"a".repeat(400)}`,
    null,
    12,
    ["/"],
  ])("%j is refused", (value) => {
    expect(cleanPath(value)).toBeNull();
  });

  it("counts a person's page without the person", () => {
    expect(countedPath("/formateurs/prenom-exemple")).toBe("/formateurs/[slug]");
    expect(countedPath("/formations/gestion")).toBe("/formations/gestion");
  });
});

describe("referrerDomain", () => {
  const own = "upwilling.fr";

  it.each([
    ["annuaire.exemple.fr", "annuaire.exemple.fr"],
    ["WWW.Exemple.FR", "www.exemple.fr"],
    ["xn--caf-dma.fr", "xn--caf-dma.fr"],
    // The other site of the same application is another site.
    ["careerboost.upwilling.fr", "careerboost.upwilling.fr"],
  ])("keeps %s as %s", (value, expected) => {
    expect(referrerDomain(value, own)).toBe(expected);
  });

  it.each([
    own,
    "UpWilling.fr",
    "192.0.2.1",
    "[2001:db8::1]",
    "2130706433",
    "exemple.fr:8080",
    "personne@exemple.fr",
    "exemple.fr/chemin",
    "https://exemple.fr",
    "exemple.fr?x=1",
    "exemple..fr",
    "-exemple.fr",
    "exemple.fr.",
    "localhost",
    "intranet",
    "serveur.local",
    "admin.localhost",
    "other",
    `${"a.".repeat(60)}fr`,
    "",
    undefined,
    { host: "exemple.fr" },
  ])("refuses %j", (value) => {
    expect(referrerDomain(value, own)).toBeNull();
  });
});

describe("isObviousBot", () => {
  it.each([
    null,
    "",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0.0.0 Safari/537.36",
    "curl/8.5.0",
    "python-requests/2.32",
  ])("%j is one", (value) => {
    expect(isObviousBot(value)).toBe(true);
  });

  it.each([
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  ])("%j is a browser", (value) => {
    expect(isObviousBot(value)).toBe(false);
  });
});

describe("createMinuteCap", () => {
  it("lets a number through per key and minute, then starts again", () => {
    const underCap = createMinuteCap(2);
    const at = (second: number) => new Date(Date.UTC(2027, 0, 1, 10, 0, second));
    expect([1, 2, 3].map((second) => underCap("upwilling", at(second)))).toEqual([
      true,
      true,
      false,
    ]);
    expect(underCap("careerboost", at(4))).toBe(true);
    expect(underCap("upwilling", at(60))).toBe(true);
  });
});
