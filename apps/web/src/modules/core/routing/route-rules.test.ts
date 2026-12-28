import { describe, expect, it } from "vitest";

import type { DeployEnv } from "../../../lib/env";
import {
  normalizePathForRules,
  resolveRoute,
  roleFromEnv,
  type AppRole,
  type RouteDecision,
} from "./route-rules";

const WEB_UPWILLING: AppRole = { kind: "web", site: "upwilling" };
const WEB_CAREERBOOST: AppRole = { kind: "web", site: "careerboost" };
const CMS: AppRole = { kind: "cms" };
const WORKER: AppRole = { kind: "worker" };
const MIGRATE: AppRole = { kind: "migrate" };
const ALL: AppRole = { kind: "all" };

type Row = [label: string, role: AppRole, host: string, path: string, expected: RouteDecision];

function decide(role: AppRole, host: string, path: string, deployEnv: DeployEnv = "production") {
  return resolveRoute({ role, rawHost: host, pathname: path, deployEnv });
}

describe("resolveRoute — production role/host matrix", () => {
  const rows: Row[] = [
    // web-upwilling: only its own host, no admin, no unlisted API.
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/", "allow"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/formations/exemple", "allow"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/ready", "allow"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/version", "allow"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/version/x", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "careerboost.upwilling.fr", "/", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "admin.upwilling.fr", "/", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "admin.upwilling.fr", "/admin", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "hooks.upwilling.fr", "/api/webhooks/stripe", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/admin", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/admin/collections/users", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/users", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/graphql", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/webhooks/stripe", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/dev/test-error", "not_found"],
    // Uploaded files are public; the media records and the previews of drafts are not (Task 5.1).
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/media/file/photo.webp", "allow"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/media", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/media/1", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/media/file", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/api/media/file/../1", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/apercu/1", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/%61percu/1", "not_found"],
    ["cms", CMS, "admin.upwilling.fr", "/apercu/1", "allow"],
    ["cms", CMS, "hooks.upwilling.fr", "/apercu/1", "not_found"],
    // web-careerboost mirrors it.
    ["web-careerboost", WEB_CAREERBOOST, "careerboost.upwilling.fr", "/apercu/1", "not_found"],
    ["web-careerboost", WEB_CAREERBOOST, "careerboost.upwilling.fr", "/", "allow"],
    ["web-careerboost", WEB_CAREERBOOST, "upwilling.fr", "/", "not_found"],
    ["web-careerboost", WEB_CAREERBOOST, "careerboost.upwilling.fr", "/admin", "not_found"],
    // cms: admin and hooks hosts only; hooks host only for webhooks.
    ["cms", CMS, "admin.upwilling.fr", "/", "allow"],
    ["cms", CMS, "admin.upwilling.fr", "/admin", "allow"],
    ["cms", CMS, "admin.upwilling.fr", "/api/users", "allow"],
    ["cms", CMS, "admin.upwilling.fr", "/api/ready", "allow"],
    ["cms", CMS, "admin.upwilling.fr", "/api/webhooks", "not_found"],
    ["cms", CMS, "admin.upwilling.fr", "/api/webhooks/stripe/upwilling", "not_found"],
    ["cms", CMS, "admin.upwilling.fr", "/API//%77ebhooks/stripe", "not_found"],
    ["cms", CMS, "hooks.upwilling.fr", "/api/webhooks/stripe", "allow"],
    ["cms", CMS, "hooks.upwilling.fr", "/api/webhooks", "allow"],
    ["cms", CMS, "hooks.upwilling.fr", "/", "not_found"],
    ["cms", CMS, "hooks.upwilling.fr", "/admin", "not_found"],
    ["cms", CMS, "hooks.upwilling.fr", "/api/users", "not_found"],
    ["cms", CMS, "hooks.upwilling.fr", "/api/version", "not_found"],
    ["cms", CMS, "hooks.upwilling.fr", "/api/webhooks-fake", "not_found"],
    ["cms", CMS, "upwilling.fr", "/", "not_found"],
    ["cms", CMS, "careerboost.upwilling.fr", "/", "not_found"],
    // worker: serves nothing.
    ["worker", WORKER, "upwilling.fr", "/", "not_found"],
    ["worker", WORKER, "admin.upwilling.fr", "/admin", "not_found"],
    // migrate (Task 3.1b): a one-off container, serves nothing either.
    ["migrate", MIGRATE, "admin.upwilling.fr", "/admin", "not_found"],
    ["migrate", MIGRATE, "upwilling.fr", "/", "not_found"],
    // unknown hosts: refused whatever the role.
    ["web-upwilling", WEB_UPWILLING, "www.upwilling.fr", "/", "not_found"],
    ["cms", CMS, "evil.example.test", "/admin", "not_found"],
    // "all" is a local-only role: in production it serves nothing.
    ["all", ALL, "upwilling.fr", "/", "not_found"],
    ["all", ALL, "admin.upwilling.fr", "/admin", "not_found"],
  ];

  it.each(rows)("%s: %s%s → %s", (_label, role, host, path, expected) => {
    expect(decide(role, host, path)).toBe(expected);
  });
});

describe("resolveRoute — recette role/host matrix (test-phase hosts, ADR-022)", () => {
  const rows: Row[] = [
    ["web-upwilling", WEB_UPWILLING, "recette.upwilling.fr", "/", "allow"],
    ["web-upwilling", WEB_UPWILLING, "recette-careerboost.upwilling.fr", "/", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "recette.upwilling.fr", "/admin", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "upwilling.fr", "/", "not_found"],
    ["web-careerboost", WEB_CAREERBOOST, "recette-careerboost.upwilling.fr", "/", "allow"],
    ["web-careerboost", WEB_CAREERBOOST, "recette.upwilling.fr", "/", "not_found"],
    ["cms", CMS, "recette-admin.upwilling.fr", "/admin", "allow"],
    ["cms", CMS, "recette-hooks.upwilling.fr", "/api/webhooks/stripe", "allow"],
    ["cms", CMS, "recette-hooks.upwilling.fr", "/admin", "not_found"],
    ["cms", CMS, "admin.upwilling.fr", "/admin", "not_found"],
    ["web-upwilling", WEB_UPWILLING, "recette.upwilling.fr", "/api/dev/test-error", "not_found"],
  ];

  it.each(rows)("%s: %s%s → %s", (_label, role, host, path, expected) => {
    expect(decide(role, host, path, "recette")).toBe(expected);
  });
});

describe("resolveRoute — liveness", () => {
  it.each([WEB_UPWILLING, CMS, WORKER, ALL])(
    "serves /api/health on any host for role %o",
    (role) => {
      expect(decide(role, "localhost", "/api/health")).toBe("allow");
      expect(decide(role, "unknown.example.test", "/api/health")).toBe("allow");
    },
  );

  it("does not extend that exception to lookalike paths", () => {
    expect(decide(CMS, "localhost", "/api/health/extra")).toBe("not_found");
    expect(decide(CMS, "localhost", "/api/ready")).toBe("not_found");
  });
});

describe("resolveRoute — path tricks cannot bypass the rules", () => {
  it.each([
    "/ADMIN",
    "/Admin/collections",
    "/%61dmin",
    "//admin",
    "/admin/",
    "/API/users",
    "/%61pi/users",
    "//api//users",
  ])("refuses %s on a public host", (path) => {
    expect(decide(WEB_UPWILLING, "upwilling.fr", path)).toBe("not_found");
  });

  it("refuses malformed percent-encoding instead of guessing", () => {
    expect(decide(WEB_UPWILLING, "upwilling.fr", "/%E0%A4%A")).toBe("not_found");
    expect(normalizePathForRules("/%E0%A4%A")).toBeNull();
  });

  it("keeps the webhook allowlist exact on the hooks host", () => {
    expect(decide(CMS, "hooks.upwilling.fr", "/API/WEBHOOKS/stripe")).toBe("allow");
    expect(decide(CMS, "hooks.upwilling.fr", "/api/webhooks/..%2fusers")).toBe("not_found");
    expect(decide(CMS, "hooks.upwilling.fr", "/api/webhooks/%2e%2e/users")).toBe("not_found");
  });
});

describe("resolveRoute — local development", () => {
  it("serves every local host in the local-only 'all' role, with the same path rules", () => {
    expect(decide(ALL, "upwilling.localhost:3000", "/", "local")).toBe("allow");
    expect(decide(ALL, "careerboost.localhost:3000", "/", "local")).toBe("allow");
    expect(decide(ALL, "admin.localhost:3000", "/admin", "local")).toBe("allow");
    expect(decide(ALL, "upwilling.localhost:3000", "/admin", "local")).toBe("not_found");
    expect(decide(ALL, "upwilling.localhost:3000", "/api/users", "local")).toBe("not_found");
    expect(decide(ALL, "unknown.localhost:3000", "/", "local")).toBe("not_found");
    expect(decide(ALL, "localhost:3000", "/", "local")).toBe("not_found");
  });

  it("exposes the dev test routes on public hosts only locally", () => {
    expect(decide(ALL, "upwilling.localhost:3000", "/api/dev/test-error", "local")).toBe("allow");
    expect(decide(WEB_UPWILLING, "upwilling.fr", "/api/dev/test-error", "production")).toBe(
      "not_found",
    );
  });

  it("refuses the /dev pages in production only, on every host and in any spelling", () => {
    expect(decide(WEB_UPWILLING, "upwilling.fr", "/dev/tokens", "production")).toBe("not_found");
    expect(decide(WEB_CAREERBOOST, "careerboost.upwilling.fr", "/DEV/tokens")).toBe("not_found");
    expect(decide(WEB_UPWILLING, "upwilling.fr", "//dev//test-error")).toBe("not_found");
    expect(decide(WEB_UPWILLING, "upwilling.fr", "/%64ev/tokens")).toBe("not_found");
    expect(decide(CMS, "admin.upwilling.fr", "/dev/tokens")).toBe("not_found");
    expect(decide(WEB_UPWILLING, "upwilling.fr", "/developpement")).toBe("allow");

    expect(decide(WEB_UPWILLING, "recette.upwilling.fr", "/dev/tokens", "recette")).toBe("allow");
    expect(
      decide(WEB_CAREERBOOST, "recette-careerboost.upwilling.fr", "/dev/tokens", "recette"),
    ).toBe("allow");
    expect(decide(ALL, "careerboost.localhost:3000", "/dev/tokens", "local")).toBe("allow");
  });

  it("applies role rules locally too (as in the local role-test containers)", () => {
    expect(decide(WEB_UPWILLING, "upwilling.localhost:3001", "/", "local")).toBe("allow");
    expect(decide(WEB_UPWILLING, "careerboost.localhost:3001", "/", "local")).toBe("not_found");
    expect(decide(CMS, "admin.localhost:3002", "/", "local")).toBe("allow");
    expect(decide(CMS, "upwilling.localhost:3002", "/", "local")).toBe("not_found");
  });
});

describe("resolveRoute — internal revalidation endpoint (Task 3.5b)", () => {
  const PATH = "/api/internal/revalidate";
  const rows: Row[] = [
    // Answered only under the container's own service name, the one the worker uses.
    ["web-upwilling, own service", WEB_UPWILLING, "web-upwilling:3000", PATH, "allow"],
    ["web-upwilling, upper case", WEB_UPWILLING, "WEB-UPWILLING:3000", PATH, "allow"],
    ["web-careerboost, own service", WEB_CAREERBOOST, "web-careerboost:3000", PATH, "allow"],
    [
      "web-upwilling, other site's service",
      WEB_UPWILLING,
      "web-careerboost:3000",
      PATH,
      "not_found",
    ],
    ["web-upwilling, without port", WEB_UPWILLING, "web-upwilling", PATH, "not_found"],
    // Never on a public host, whatever the role.
    ["web-upwilling, public host", WEB_UPWILLING, "upwilling.fr", PATH, "not_found"],
    ["cms, admin host", CMS, "admin.upwilling.fr", PATH, "not_found"],
    ["cms, hooks host", CMS, "hooks.upwilling.fr", PATH, "not_found"],
    ["cms, a web service name", CMS, "web-upwilling:3000", PATH, "not_found"],
    ["worker", WORKER, "web-upwilling:3000", PATH, "not_found"],
    // Nothing else exists under /api/internal, and the service name opens nothing else.
    [
      "web-upwilling, other internal path",
      WEB_UPWILLING,
      "web-upwilling:3000",
      "/api/internal/x",
      "not_found",
    ],
    [
      "web-upwilling, prefix itself",
      WEB_UPWILLING,
      "web-upwilling:3000",
      "/api/internal",
      "not_found",
    ],
    ["web-upwilling, a page", WEB_UPWILLING, "web-upwilling:3000", "/a-propos", "not_found"],
    [
      "web-upwilling, encoded path",
      WEB_UPWILLING,
      "upwilling.fr",
      "/api/%69nternal/revalidate",
      "not_found",
    ],
  ];
  it.each(rows)("%s: %s%s → %s", (_label, role, host, path, expected) => {
    expect(decide(role, host, path)).toBe(expected);
  });

  it("accepts either site's service name in the local all-roles process, never elsewhere", () => {
    expect(decide(ALL, "web-upwilling:3000", PATH, "local")).toBe("allow");
    expect(decide(ALL, "web-careerboost:3000", PATH, "local")).toBe("allow");
    expect(decide(ALL, "upwilling.localhost:3000", PATH, "local")).toBe("not_found");
    expect(decide(ALL, "admin.localhost:3000", PATH, "local")).toBe("not_found");
    expect(decide(ALL, "web-upwilling:3000", PATH, "recette")).toBe("not_found");
    expect(decide(WEB_UPWILLING, "upwilling.localhost:3000", PATH, "local")).toBe("not_found");
  });
});

describe("roleFromEnv", () => {
  it("maps each validated configuration to its role", () => {
    expect(roleFromEnv({})).toEqual({ kind: "all" });
    expect(roleFromEnv({ APP_ROLE: "web", SITE: "careerboost" })).toEqual({
      kind: "web",
      site: "careerboost",
    });
    expect(roleFromEnv({ APP_ROLE: "cms" })).toEqual({ kind: "cms" });
    expect(roleFromEnv({ APP_ROLE: "worker" })).toEqual({ kind: "worker" });
    expect(roleFromEnv({ APP_ROLE: "migrate" })).toEqual({ kind: "migrate" });
  });

  it("refuses a web role without a site rather than guessing one", () => {
    expect(() => roleFromEnv({ APP_ROLE: "web" })).toThrow(/requires SITE/);
  });
});
