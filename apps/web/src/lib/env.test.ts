import { describe, expect, it } from "vitest";

import { EnvValidationError, parseEnv } from "./env";

// A deployed worker's minimum (Task 3.4a): database, secret and SMTP. Synthetic values.
const WORKER = {
  APP_ROLE: "worker",
  DATABASE_URL: "postgres://app:synthetic@postgres:5432/app",
  PAYLOAD_SECRET: "a".repeat(32),
  SMTP_HOST: "mailpit",
  EMAIL_FROM_ADDRESS: "ne-pas-repondre@example.test",
  SITE_URL_UPWILLING: "https://recette.example.test",
  SITE_URL_CAREERBOOST: "https://recette-careerboost.example.test",
};
// Defaults every parse result carries.
const EMAIL_DEFAULTS = { SMTP_PORT: 1025, SMTP_SECURE: "false", EMAIL_FROM_NAME: "UpWilling" };

describe("parseEnv", () => {
  it("accepts a valid environment and applies defaults", () => {
    expect(parseEnv({ DEPLOY_ENV: "local" })).toEqual({
      DEPLOY_ENV: "local",
      LOG_LEVEL: "info",
      APP_VERSION: "local",
      ...EMAIL_DEFAULTS,
    });
  });

  it("ignores variables it does not know", () => {
    expect(parseEnv({ DEPLOY_ENV: "local", PATH: "/usr/bin", HOME: "/home/node" })).toEqual({
      DEPLOY_ENV: "local",
      LOG_LEVEL: "info",
      APP_VERSION: "local",
      ...EMAIL_DEFAULTS,
    });
  });

  it("treats an empty optional value as not set", () => {
    expect(parseEnv({ DEPLOY_ENV: "local", LOG_LEVEL: "" }).LOG_LEVEL).toBe("info");
  });

  it("rejects an unknown log level", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "local", LOG_LEVEL: "verbose" })).toThrow(
      /LOG_LEVEL is invalid/,
    );
  });

  it("reports a missing variable by name", () => {
    expect(() => parseEnv({})).toThrow(EnvValidationError);
    expect(() => parseEnv({})).toThrow(/DEPLOY_ENV is missing/);
  });

  it("treats an empty value as missing", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "" })).toThrow(/DEPLOY_ENV is missing/);
  });

  it("reports an invalid value with the allowed values", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "staging" })).toThrow(
      /DEPLOY_ENV is invalid: expected one of "local", "recette", "production"/,
    );
  });

  it("never echoes the rejected value, which could be a secret", () => {
    const secretLookingValue = "sk_live_should_never_appear";
    try {
      parseEnv({ DEPLOY_ENV: secretLookingValue });
      expect.unreachable("parseEnv should have thrown");
    } catch (error) {
      if (!(error instanceof EnvValidationError)) {
        throw error;
      }
      expect(error.message).not.toContain(secretLookingValue);
    }
  });
});

describe("parseEnv — container role (APP_ROLE, SITE)", () => {
  it("allows no role locally: one process serves every host (pnpm dev, e2e)", () => {
    expect(parseEnv({ DEPLOY_ENV: "local" }).APP_ROLE).toBeUndefined();
  });

  it.each(["recette", "production"])("requires a role when DEPLOY_ENV is %s", (deployEnv) => {
    expect(() => parseEnv({ DEPLOY_ENV: deployEnv })).toThrow(
      /APP_ROLE is missing \(required when DEPLOY_ENV is recette or production\)/,
    );
  });

  it("accepts each role with the variables it needs", () => {
    const database = {
      DATABASE_URL: "postgres://app@postgres:5432/app",
      PAYLOAD_SECRET: "a".repeat(32),
    };
    expect(
      parseEnv({
        DEPLOY_ENV: "production",
        APP_ROLE: "web",
        SITE: "upwilling",
        SITE_URL_UPWILLING: "https://upwilling.fr",
        AUTH_COOKIE_DOMAIN: ".upwilling.fr",
        // Synthetic keys (Task 3.4e): production sites need real Turnstile keys.
        TURNSTILE_SITE_KEY: "0x4AAAAAAASyntheticSiteKey",
        TURNSTILE_SECRET_KEY: "0x4AAAAAAASyntheticSecretKey000000",
        ...database,
      }),
    ).toMatchObject({
      APP_ROLE: "web",
      SITE: "upwilling",
    });
    expect(parseEnv({ DEPLOY_ENV: "recette", ...WORKER }).APP_ROLE).toBe("worker");
  });

  it("requires SITE for the web role", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "production", APP_ROLE: "web" })).toThrow(
      /SITE is missing \(required when APP_ROLE is web\)/,
    );
  });

  it("refuses SITE for other roles, where it would be misleading", () => {
    expect(() =>
      parseEnv({ DEPLOY_ENV: "production", APP_ROLE: "cms", SITE: "upwilling" }),
    ).toThrow(/SITE is invalid: only allowed when APP_ROLE is web/);
    expect(() => parseEnv({ DEPLOY_ENV: "local", SITE: "upwilling" })).toThrow(/SITE is invalid/);
  });

  it("refuses unknown roles and sites with the allowed values", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "local", APP_ROLE: "admin" })).toThrow(
      /APP_ROLE is invalid: expected one of "web", "cms", "worker"/,
    );
    expect(() => parseEnv({ DEPLOY_ENV: "local", APP_ROLE: "web", SITE: "vlab" })).toThrow(
      /SITE is invalid: expected one of "upwilling", "careerboost"/,
    );
  });
});

describe("parseEnv — APP_VERSION (baked into the image, Task 1.5)", () => {
  it("accepts a full commit SHA", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    expect(parseEnv({ DEPLOY_ENV: "recette", ...WORKER, APP_VERSION: sha }).APP_VERSION).toBe(sha);
  });

  it("refuses anything else, so /api/version never echoes an arbitrary value", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "local", APP_VERSION: "0123abc" })).toThrow(
      /APP_VERSION is invalid: must be a full commit SHA or local/,
    );
    expect(() => parseEnv({ DEPLOY_ENV: "local", APP_VERSION: "<script>" })).toThrow(
      /APP_VERSION is invalid/,
    );
  });
});

describe("parseEnv — Payload and R2 (Tasks 3.1a, 3.1b)", () => {
  const cms = {
    DEPLOY_ENV: "recette",
    APP_ROLE: "cms",
    DATABASE_URL: "postgres://app:synthetic@postgres:5432/app",
    PAYLOAD_SECRET: "a".repeat(32),
    ADMIN_URL: "https://admin-recette.example.test",
  };

  it("accepts a cms container with its database and secret", () => {
    expect(parseEnv(cms)).toMatchObject({ APP_ROLE: "cms", DATABASE_URL: cms.DATABASE_URL });
  });

  it("refuses a web, cms, migrate or worker container without database or secret", () => {
    for (const role of ["cms", "migrate", "web", "worker"]) {
      const site = role === "web" ? { SITE: "upwilling" } : {};
      const parse = () => parseEnv({ DEPLOY_ENV: "recette", APP_ROLE: role, ...site });
      expect(parse).toThrow(`DATABASE_URL is missing (required when APP_ROLE is ${role})`);
      expect(parse).toThrow(`PAYLOAD_SECRET is missing (required when APP_ROLE is ${role})`);
    }
  });

  it("leaves them optional locally without a role, where only Payload itself needs them", () => {
    expect(parseEnv({ DEPLOY_ENV: "local" }).DATABASE_URL).toBeUndefined();
  });

  it("refuses a production cms without R2 (ADR-008), but not a production migrate container", () => {
    const production = { ...cms, DEPLOY_ENV: "production" };
    expect(() => parseEnv(production)).toThrow(
      "R2_ENDPOINT is missing (production media must be on R2, ADR-008)",
    );
    expect(parseEnv({ ...production, APP_ROLE: "migrate" }).APP_ROLE).toBe("migrate");
  });

  it("refuses a short secret and a database URL that is not PostgreSQL", () => {
    expect(() => parseEnv({ ...cms, PAYLOAD_SECRET: "too-short" })).toThrow(
      /PAYLOAD_SECRET is invalid: must be at least 32 characters/,
    );
    expect(() => parseEnv({ ...cms, DATABASE_URL: "mysql://x" })).toThrow(
      /DATABASE_URL is invalid/,
    );
  });

  it("requires the four R2 variables together", () => {
    const r2 = {
      R2_ENDPOINT: "https://account.r2.cloudflarestorage.com",
      R2_ACCESS_KEY_ID: "synthetic-key-id",
      R2_SECRET_ACCESS_KEY: "synthetic-secret",
      R2_PUBLIC_BUCKET: "media",
    };
    expect(parseEnv({ ...cms, ...r2 }).R2_PUBLIC_BUCKET).toBe("media");
    expect(() => parseEnv({ ...cms, R2_ENDPOINT: r2.R2_ENDPOINT })).toThrow(
      /R2_ACCESS_KEY_ID is missing \(the R2 variables are set together or not at all\)/,
    );
    expect(() => parseEnv({ ...cms, ...r2, R2_ENDPOINT: "http://insecure.example" })).toThrow(
      /R2_ENDPOINT is invalid/,
    );
  });
});

describe("parseEnv — public address of the media (Task 5.9)", () => {
  const web = {
    ...cms,
    APP_ROLE: "web",
    SITE: "careerboost",
    DEPLOY_ENV: "recette",
    SITE_URL_CAREERBOOST: "https://recette-careerboost.upwilling.fr",
  };

  it("is optional, and an exact origin", () => {
    expect(parseEnv(web).MEDIA_PUBLIC_URL).toBeUndefined();
    expect(parseEnv({ ...web, MEDIA_PUBLIC_URL: "" }).MEDIA_PUBLIC_URL).toBeUndefined();
    const url = "https://media.example.test";
    expect(parseEnv({ ...web, MEDIA_PUBLIC_URL: url }).MEDIA_PUBLIC_URL).toBe(url);
    for (const wrong of [
      `${url}/`,
      `${url}/media`,
      `${url}; script-src *`,
      "https://*.example.test",
      "https://user@media.example.test",
      "media.example.test",
    ]) {
      expect(() => parseEnv({ ...web, MEDIA_PUBLIC_URL: wrong }), wrong).toThrow(
        /MEDIA_PUBLIC_URL is invalid: must be an origin/,
      );
    }
  });

  it("refuses plain http outside local, and R2's private API address", () => {
    const http = { MEDIA_PUBLIC_URL: "http://localhost:4000" };
    expect(() => parseEnv({ ...web, ...http })).toThrow(/must use https outside local/);
    expect(parseEnv({ ...web, ...http, DEPLOY_ENV: "local" }).MEDIA_PUBLIC_URL).toBe(
      http.MEDIA_PUBLIC_URL,
    );
    expect(() =>
      parseEnv({ ...web, MEDIA_PUBLIC_URL: "https://account.r2.cloudflarestorage.com" }),
    ).toThrow(/R2's private API/);
  });

  it("belongs to the site containers only", () => {
    expect(() =>
      parseEnv({ DEPLOY_ENV: "local", MEDIA_PUBLIC_URL: "https://media.example.test" }),
    ).toThrow(/MEDIA_PUBLIC_URL is invalid: only allowed when APP_ROLE is web/);
  });
});

describe("parseEnv — outgoing email (Task 3.4a)", () => {
  it("accepts a deployed worker with SMTP and reads the port and TLS settings", () => {
    const env = parseEnv({ DEPLOY_ENV: "production", ...WORKER, SMTP_PORT: "587" });
    expect(env).toMatchObject({ SMTP_HOST: "mailpit", SMTP_PORT: 587, SMTP_SECURE: "false" });
  });

  it("refuses a deployed worker without SMTP, but not a local one", () => {
    const { SMTP_HOST: _host, EMAIL_FROM_ADDRESS: _from, ...withoutSmtp } = WORKER;
    expect(() => parseEnv({ DEPLOY_ENV: "recette", ...withoutSmtp })).toThrow(
      "SMTP_HOST is missing (required when APP_ROLE is worker outside local)",
    );
    expect(parseEnv({ DEPLOY_ENV: "local", ...withoutSmtp }).SMTP_HOST).toBeUndefined();
  });

  it("refuses a deployed worker without either site's address, which its emails link to (Tasks 5.5, 6.2)", () => {
    for (const variable of ["SITE_URL_UPWILLING", "SITE_URL_CAREERBOOST"] as const) {
      const withoutUrl = { ...WORKER, [variable]: undefined };
      expect(() => parseEnv({ DEPLOY_ENV: "recette", ...withoutUrl })).toThrow(
        `${variable} is missing (required when APP_ROLE is worker outside local)`,
      );
      expect(parseEnv({ DEPLOY_ENV: "local", ...withoutUrl })[variable]).toBeUndefined();
    }
  });

  it("needs a sender address with SMTP, and the user and password together", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "local", SMTP_HOST: "127.0.0.1" })).toThrow(
      "EMAIL_FROM_ADDRESS is missing (required when SMTP_HOST is set)",
    );
    expect(() => parseEnv({ DEPLOY_ENV: "local", SMTP_USER: "relay-user" })).toThrow(
      "SMTP_PASSWORD is missing (SMTP_USER and SMTP_PASSWORD are set together or not at all)",
    );
  });

  it("refuses an invalid port or sender address", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "local", SMTP_PORT: "70000" })).toThrow(
      /SMTP_PORT is invalid/,
    );
    expect(() => parseEnv({ DEPLOY_ENV: "local", EMAIL_FROM_ADDRESS: "nope" })).toThrow(
      /EMAIL_FROM_ADDRESS is invalid/,
    );
  });
});

describe("parseEnv — accounts (Task 3.4b)", () => {
  const database = {
    DATABASE_URL: "postgres://app@postgres:5432/app",
    PAYLOAD_SECRET: "a".repeat(32),
  };
  const careerboostWeb = { APP_ROLE: "web", SITE: "careerboost", ...database };

  it("requires a deployed site's own public address, not the other site's", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "recette", ...careerboostWeb })).toThrow(
      /SITE_URL_CAREERBOOST is missing \(required when APP_ROLE is web for careerboost outside local\)/,
    );
    expect(
      parseEnv({
        DEPLOY_ENV: "recette",
        ...careerboostWeb,
        SITE_URL_CAREERBOOST: "https://careerboost-recette.example.test",
      }).SITE_URL_UPWILLING,
    ).toBeUndefined();
    expect(parseEnv({ DEPLOY_ENV: "local", ...careerboostWeb }).SITE).toBe("careerboost");
  });

  it("accepts an origin only, http or https", () => {
    const withUrl = (url: string) =>
      parseEnv({ DEPLOY_ENV: "local", SITE_URL_UPWILLING: url }).SITE_URL_UPWILLING;
    expect(withUrl("https://upwilling.fr")).toBe("https://upwilling.fr");
    expect(withUrl("http://upwilling.localhost:3000")).toBe("http://upwilling.localhost:3000");
    expect(() => withUrl("https://upwilling.fr/compte")).toThrow(/SITE_URL_UPWILLING is invalid/);
    expect(() => withUrl("ftp://upwilling.fr")).toThrow(/SITE_URL_UPWILLING is invalid/);
  });

  it("requires the shared cookie domain for production web and cms only", () => {
    expect(() =>
      parseEnv({
        DEPLOY_ENV: "production",
        APP_ROLE: "cms",
        R2_ENDPOINT: "https://r2.example.test",
        ...database,
      }),
    ).toThrow(/AUTH_COOKIE_DOMAIN is missing \(required in production for web and cms, ADR-006\)/);
    expect(parseEnv({ DEPLOY_ENV: "recette", ...WORKER }).AUTH_COOKIE_DOMAIN).toBeUndefined();
  });

  it("accepts a domain and refuses anything else as the cookie domain", () => {
    const withDomain = (domain: string) =>
      parseEnv({ DEPLOY_ENV: "local", AUTH_COOKIE_DOMAIN: domain }).AUTH_COOKIE_DOMAIN;
    expect(withDomain(".upwilling.fr")).toBe(".upwilling.fr");
    expect(withDomain("tail0000aa.ts.net")).toBe("tail0000aa.ts.net");
    expect(() => withDomain("https://upwilling.fr")).toThrow(/AUTH_COOKIE_DOMAIN is invalid/);
    expect(() => withDomain("localhost")).toThrow(/AUTH_COOKIE_DOMAIN is invalid/);
  });
});

describe("parseEnv — password reset (Task 3.4c)", () => {
  const cms = {
    APP_ROLE: "cms",
    DATABASE_URL: "postgres://app@postgres:5432/app",
    PAYLOAD_SECRET: "a".repeat(32),
  };

  it("requires the admin's public address for a deployed cms only", () => {
    expect(() => parseEnv({ DEPLOY_ENV: "recette", ...cms })).toThrow(
      /ADMIN_URL is missing \(required when APP_ROLE is cms outside local\)/,
    );
    expect(
      parseEnv({ DEPLOY_ENV: "recette", ...cms, ADMIN_URL: "https://admin-recette.example.test" })
        .ADMIN_URL,
    ).toBe("https://admin-recette.example.test");
    expect(parseEnv({ DEPLOY_ENV: "local", ...cms }).ADMIN_URL).toBeUndefined();
    expect(parseEnv({ DEPLOY_ENV: "recette", ...WORKER }).ADMIN_URL).toBeUndefined();
  });

  it("accepts an origin only", () => {
    expect(() =>
      parseEnv({ DEPLOY_ENV: "local", ADMIN_URL: "https://admin.upwilling.fr/admin" }),
    ).toThrow(/ADMIN_URL is invalid/);
  });
});

describe("parseEnv — Turnstile (Task 3.4e)", () => {
  const productionWeb = {
    DEPLOY_ENV: "production",
    APP_ROLE: "web",
    SITE: "upwilling",
    DATABASE_URL: "postgres://app@postgres:5432/app",
    PAYLOAD_SECRET: "a".repeat(32),
    SITE_URL_UPWILLING: "https://upwilling.example.test",
    AUTH_COOKIE_DOMAIN: ".example.test",
  };
  // Synthetic, shaped like real keys; not Cloudflare's test keys.
  const realKeys = {
    TURNSTILE_SITE_KEY: "0x4AAAAAAASyntheticSiteKey",
    TURNSTILE_SECRET_KEY: "0x4AAAAAAASyntheticSecretKey000000",
  };

  it("leaves both keys optional outside production (the test keys apply)", () => {
    expect(parseEnv({ DEPLOY_ENV: "local" }).TURNSTILE_SITE_KEY).toBeUndefined();
    expect(parseEnv({ DEPLOY_ENV: "recette", ...WORKER }).TURNSTILE_SECRET_KEY).toBeUndefined();
  });

  it("needs both keys together", () => {
    expect(() =>
      parseEnv({ DEPLOY_ENV: "local", TURNSTILE_SITE_KEY: realKeys.TURNSTILE_SITE_KEY }),
    ).toThrow(/TURNSTILE_SECRET_KEY is missing \(TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY/);
  });

  it("requires real keys on a production site, and refuses Cloudflare's test keys there", () => {
    expect(() => parseEnv(productionWeb)).toThrow(
      /TURNSTILE_SITE_KEY is missing \(required in production for web, Task 3\.4e\)/,
    );
    expect(() =>
      parseEnv({
        ...productionWeb,
        TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
        TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
      }),
    ).toThrow(
      /TURNSTILE_SECRET_KEY is invalid: Cloudflare's test keys are not allowed in production/,
    );
    expect(parseEnv({ ...productionWeb, ...realKeys }).TURNSTILE_SITE_KEY).toBe(
      realKeys.TURNSTILE_SITE_KEY,
    );
  });

  it("refuses a key with characters a key never has", () => {
    expect(() =>
      parseEnv({
        DEPLOY_ENV: "local",
        ...realKeys,
        TURNSTILE_SITE_KEY: "<script>alert(1)</script>",
      }),
    ).toThrow(/TURNSTILE_SITE_KEY is invalid/);
  });
});

describe("Stripe (ADR-011)", () => {
  const PRODUCTION_WORKER = { ...WORKER, DEPLOY_ENV: "production" };

  it("accepts test keys and the simulator outside production", () => {
    const env = parseEnv({
      DEPLOY_ENV: "local",
      STRIPE_API_URL: "http://127.0.0.1:3112",
      STRIPE_SECRET_KEY__UPWILLING: "sk_test_sim_upwilling",
      STRIPE_WEBHOOK_SECRET__UPWILLING: "whsec_sim_upwilling",
    });
    expect(env.STRIPE_API_URL).toBe("http://127.0.0.1:3112");
    expect(env.STRIPE_SECRET_KEY__CAREERBOOST).toBeUndefined();
  });

  it("refuses the simulator and test keys in production", () => {
    expect(() =>
      parseEnv({ ...PRODUCTION_WORKER, STRIPE_API_URL: "http://127.0.0.1:3112" }),
    ).toThrow(/STRIPE_API_URL is invalid: the Stripe simulator/);
    for (const key of ["sk_test_synthetic", "rk_test_synthetic", "sk_test_live_synthetic"]) {
      expect(() => parseEnv({ ...PRODUCTION_WORKER, STRIPE_SECRET_KEY__CAREERBOOST: key })).toThrow(
        /STRIPE_SECRET_KEY__CAREERBOOST is invalid: Stripe test keys/,
      );
    }
    expect(() =>
      parseEnv({ ...PRODUCTION_WORKER, STRIPE_SECRET_KEY__CAREERBOOST: "sk_live_synthetic" }),
    ).not.toThrow();
  });

  it("refuses live keys everywhere else, without repeating them", () => {
    for (const deployEnv of ["local", "recette"]) {
      const parse = () =>
        parseEnv({
          ...WORKER,
          DEPLOY_ENV: deployEnv,
          STRIPE_SECRET_KEY__UPWILLING: "sk_live_synthetic",
        });
      expect(parse).toThrow(/STRIPE_SECRET_KEY__UPWILLING is invalid: Stripe live keys/);
      expect(parse).not.toThrow(/sk_live/);
    }
  });

  it("refuses a value pasted into the wrong variable", () => {
    expect(() =>
      parseEnv({ DEPLOY_ENV: "local", STRIPE_WEBHOOK_SECRET__UPWILLING: "sk_test_synthetic" }),
    ).toThrow(/STRIPE_WEBHOOK_SECRET__UPWILLING is invalid/);
  });
});
