import { describe, expect, it } from "vitest";

import { contentSecurityPolicy, type CspRequest } from "./content-security-policy";

const SITE = { kind: "site", tenant: "careerboost" } as const;

const policy = (request: Partial<CspRequest>): Record<string, string> =>
  Object.fromEntries(
    contentSecurityPolicy({
      target: SITE,
      pathname: "/",
      nonce: "abc",
      development: false,
      ...request,
    })
      .split("; ")
      .map((directive) => {
        const [name = "", ...values] = directive.split(" ");
        return [name, values.join(" ")];
      }),
  );

describe("contentSecurityPolicy", () => {
  it("lets a public page run our scripts and Turnstile's only, never an inline one without the nonce", () => {
    const page = policy({ pathname: "/contact" });
    expect(page["script-src"]).toBe("'self' 'nonce-abc' https://challenges.cloudflare.com");
    expect(page["object-src"]).toBe("'none'");
    expect(page["base-uri"]).toBe("'none'");
    expect(page["frame-ancestors"]).toBe("'none'");
  });

  it("lets a payment form continue to Stripe, and to the simulator only when there is one", () => {
    expect(policy({})["form-action"]).toBe("'self' https://checkout.stripe.com");
    expect(policy({ paymentSimulator: "http://127.0.0.1:3112" })["form-action"]).toBe(
      "'self' https://checkout.stripe.com http://127.0.0.1:3112",
    );
  });

  it("lets images come from the site, and from the media bucket's exact address when there is one", () => {
    expect(policy({})["img-src"]).toBe("'self' data: blob:");
    const mediaOrigin = "https://media.example.test";
    const page = policy({ mediaOrigin });
    expect(page["img-src"]).toBe("'self' data: blob: https://media.example.test");
    // Images only: nothing else may load from there.
    const others = Object.entries(page).filter(([name]) => name !== "img-src");
    expect(others.some(([, values]) => values.includes(mediaOrigin))).toBe(false);
  });

  it("allows eval in development only", () => {
    expect(policy({ development: true })["script-src"]).toContain("'unsafe-eval'");
    expect(policy({})["script-src"]).not.toContain("eval");
  });

  it("does not restrict what a file or an API answer may load, but nobody may frame it", () => {
    for (const pathname of [
      "/documents/12",
      "/api/media/file/plan.pdf",
      "/compte/adhesion/recu/3",
    ]) {
      expect(policy({ pathname }), pathname).toEqual({
        "base-uri": "'none'",
        "frame-ancestors": "'none'",
      });
    }
    expect(policy({ pathname: "/documents" })["script-src"]).toBeDefined();
  });

  it("lets the admin frame its own previews, and nobody else", () => {
    const admin = policy({ target: { kind: "admin" }, pathname: "/admin" });
    expect(admin["frame-ancestors"]).toBe("'self'");
    expect(admin["script-src"]).toBeUndefined();
  });

  it("refuses frames on refused hosts too", () => {
    expect(policy({ target: null })["frame-ancestors"]).toBe("'none'");
  });
});
