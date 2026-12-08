import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { getEnv } from "../../../lib/env";
import type { TenantSlug } from "../tenancy/hosts";
import { resolveHost } from "../tenancy/resolve-host";

/**
 * The site whose host received the request (from the Host header only, never from the form or the URL).
 * Account pages and actions exist on the public sites only: anywhere else they answer 404.
 */
export async function requireSite(): Promise<TenantSlug> {
  const target = resolveHost((await headers()).get("host"), getEnv().DEPLOY_ENV);
  if (target?.kind !== "site") {
    notFound();
  }
  return target.tenant;
}
