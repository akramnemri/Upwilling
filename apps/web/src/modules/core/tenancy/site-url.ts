import { SITE_URL_VARIABLES, type Env } from "../../../lib/env";
import type { TenantSlug } from "./hosts";

/**
 * Public address (origin, no trailing slash) of a site, for absolute links in emails (Task 3.4b). Read from the
 * environment, never from the request's Host: on recette the proxy rewrites Host to a name nobody can open
 * (ADR-025), and a Host header is client-controlled. Locally it defaults to the site's *.localhost address.
 * Env validation guarantees the variable on a deployed web container; anywhere else a missing one is a bug.
 */
export function siteUrl(
  tenant: TenantSlug,
  env: Pick<Env, "DEPLOY_ENV" | "SITE_URL_UPWILLING" | "SITE_URL_CAREERBOOST">,
): string {
  const variable = SITE_URL_VARIABLES[tenant];
  const configured = env[variable];
  if (configured !== undefined) {
    return configured;
  }
  if (env.DEPLOY_ENV === "local") {
    return `http://${tenant}.localhost:3000`;
  }
  throw new Error(`${variable} is not set: cannot build links for ${tenant}`);
}

/**
 * Public address (origin) of the admin, for the link in a password reset asked from the admin (Task 3.4c). Same
 * rules as `siteUrl`: from the environment, never from Host; locally http://admin.localhost:3000.
 */
export function adminUrl(env: Pick<Env, "DEPLOY_ENV" | "ADMIN_URL">): string {
  if (env.ADMIN_URL !== undefined) {
    return env.ADMIN_URL;
  }
  if (env.DEPLOY_ENV === "local") {
    return "http://admin.localhost:3000";
  }
  throw new Error("ADMIN_URL is not set: cannot build links to the admin");
}
