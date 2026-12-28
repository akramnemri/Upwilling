import type { DeployEnv, Env } from "../../../lib/env";
import { TENANT_SLUGS, type HostTarget, type TenantSlug } from "../tenancy/hosts";
import { resolveHost } from "../tenancy/resolve-host";
import { INTERNAL_REVALIDATE_PATH, internalWebHost } from "../revalidation/tags";

/**
 * What this process serves (01_ARCHITECTURE.md §5.3). One image runs as several containers;
 * each container only answers for its own hosts, so a bug or overload in one cannot leak into another.
 */
export type AppRole =
  | { kind: "web"; site: TenantSlug }
  | { kind: "cms" }
  | { kind: "worker" }
  // One-off migration container (Task 3.1b): serves no HTTP either.
  | { kind: "migrate" }
  // Every role at once: local development and e2e only (env validation refuses it elsewhere: Task 1.1, decision D1).
  | { kind: "all" };

export type RouteDecision = "allow" | "not_found";

// Liveness is checked by Docker from inside the container (Host: localhost), so it bypasses every rule.
// It returns a constant and reads no data, so exposing it on every host leaks nothing.
const LIVENESS_PATH = "/api/health";

// API endpoints a public site may expose. Everything else under /api (Payload's REST and GraphQL APIs
// from Milestone 3, webhooks, internal routes) is refused on public hosts: deny by default.
const SITE_PUBLIC_API_PATHS = new Set(["/api/ready", "/api/version"]);

// Uploaded public images and files (Task 5.1): pages show them, so each site serves them from its own address. Only
// the file itself (Payload's `/api/media/file/<name>`), never the media records.
const MEDIA_FILES_PREFIX = "/api/media/file";

// Endpoints for the other containers of the stack only (Task 3.5b): refused on every public host, whatever the
// role, and answered only under the container's own service name (see internalRoute).
const INTERNAL_API_PREFIX = "/api/internal";

// Webhook receivers: answered on the hooks host only.
const WEBHOOKS_API_PREFIX = "/api/webhooks";

// Developer pages (test error page, token preview): never in production, on any host. The pages check
// the environment themselves as well; this rule makes sure a new /dev page cannot forget it.
const DEV_PAGES_PREFIX = "/dev";

/**
 * Previews of unpublished pages (Task 5.1): on the admin host only, where staff are logged in. The containers that
 * serve the public never render a draft, whoever asks.
 */
export const PREVIEW_PATH_PREFIX = "/apercu";

/** Derives the role from a validated environment. */
export function roleFromEnv(env: Pick<Env, "APP_ROLE" | "SITE">): AppRole {
  switch (env.APP_ROLE) {
    case undefined:
      return { kind: "all" };
    case "web":
      if (env.SITE === undefined) {
        // parseEnv refuses this combination; reaching it means the environment was not validated.
        throw new Error("APP_ROLE=web requires SITE");
      }
      return { kind: "web", site: env.SITE };
    case "cms":
      return { kind: "cms" };
    case "worker":
      return { kind: "worker" };
    case "migrate":
      return { kind: "migrate" };
  }
}

/**
 * Decides whether this process may answer a request. Two independent layers must both allow it:
 * 1. the role decides which hosts this process serves;
 * 2. the kind of host decides which paths exist on it (same rules in every role, including local "all").
 */
export function resolveRoute(request: {
  role: AppRole;
  rawHost: string | null | undefined;
  pathname: string;
  deployEnv: DeployEnv;
}): RouteDecision {
  const { role, rawHost, pathname, deployEnv } = request;
  if (pathname === LIVENESS_PATH) {
    return "allow";
  }

  const path = normalizePathForRules(pathname);
  if (path === null) {
    return "not_found";
  }
  if (isUnder(path, INTERNAL_API_PREFIX)) {
    return internalRoute(role, rawHost, path, deployEnv);
  }
  const target = resolveHost(rawHost, deployEnv);
  if (target === null) {
    return "not_found";
  }

  return roleServesHost(role, target, deployEnv) && hostServesPath(target, path, deployEnv)
    ? "allow"
    : "not_found";
}

/**
 * The internal revalidation endpoint (01_ARCHITECTURE.md §5.4): a web container answers it under its own Compose
 * service name only (`web-upwilling:3000`), the name the worker uses over the private network. Caddy only ever
 * forwards public host names, so no request from outside carries it. Locally (role "all", one process for every
 * site) either site's service name is accepted, so the worker can reach the dev server. The endpoint checks the
 * shared secret as well: this rule only keeps it off the public hosts.
 */
function internalRoute(
  role: AppRole,
  rawHost: string | null | undefined,
  path: string,
  deployEnv: DeployEnv,
): RouteDecision {
  if (path !== INTERNAL_REVALIDATE_PATH || rawHost === null || rawHost === undefined) {
    return "not_found";
  }
  const host = rawHost.toLowerCase();
  switch (role.kind) {
    case "web":
      return host === internalWebHost(role.site) ? "allow" : "not_found";
    case "all":
      return deployEnv === "local" && TENANT_SLUGS.some((site) => host === internalWebHost(site))
        ? "allow"
        : "not_found";
    case "cms":
    case "worker":
    case "migrate":
      return "not_found";
  }
}

function roleServesHost(role: AppRole, target: HostTarget, deployEnv: DeployEnv): boolean {
  switch (role.kind) {
    case "web":
      return target.kind === "site" && target.tenant === role.site;
    case "cms":
      return target.kind === "admin" || target.kind === "hooks";
    case "worker":
    case "migrate":
      // Neither serves HTTP at all; this only matters if someone starts Next.js with that role.
      return false;
    case "all":
      // Startup already refuses this outside local; checked again so a mistake cannot open every host.
      return deployEnv === "local";
  }
}

function hostServesPath(target: HostTarget, path: string, deployEnv: DeployEnv): boolean {
  if (deployEnv === "production" && isUnder(path, DEV_PAGES_PREFIX)) {
    return false;
  }
  switch (target.kind) {
    case "site":
      if (isUnder(path, "/admin") || isUnder(path, PREVIEW_PATH_PREFIX)) {
        return false;
      }
      if (isUnder(path, "/api")) {
        return (
          SITE_PUBLIC_API_PATHS.has(path) ||
          path.startsWith(`${MEDIA_FILES_PREFIX}/`) ||
          (deployEnv === "local" && isUnder(path, "/api/dev"))
        );
      }
      return true;
    case "admin":
      // Webhooks have their own host: the admin sits behind an access control that providers cannot pass.
      return !isUnder(path, WEBHOOKS_API_PREFIX);
    case "hooks":
      // Webhook receivers only: providers never need anything else on this host.
      return isUnder(path, WEBHOOKS_API_PREFIX);
  }
}

/**
 * Canonical form of a path for rule matching only (the request itself is not changed): percent-decoded,
 * lowercase, repeated slashes collapsed. Without this, `/%61dmin`, `/ADMIN` or `//admin` could slip past a
 * prefix check while the router still serves them. Returns null for malformed encoding and for `.`/`..`
 * segments left after decoding (`/api/webhooks/..%2fusers`): no legitimate URL needs them.
 */
export function normalizePathForRules(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const path = decoded.toLowerCase().replace(/\/{2,}/g, "/");
  return path.split("/").some((segment) => segment === "." || segment === "..") ? null : path;
}

function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}
