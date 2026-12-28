import { headers } from "next/headers";
import { cache } from "react";

import { getEnv } from "../../../lib/env";
import { resolveHost } from "../../core";
import { siteUrl } from "../../core/server";
import { isIndexable } from "../indexing";
import { siteOrigin, type SiteRequest } from "../site-metadata";

/** The public site this request is for, from its Host header only; null on the admin host. Once per request. */
export const requestedSite = cache(
  async (): Promise<(SiteRequest & { indexable: boolean }) | null> => {
    const rawHost = (await headers()).get("host");
    const env = getEnv();
    const target = resolveHost(rawHost, env.DEPLOY_ENV);
    return target?.kind === "site"
      ? {
          target,
          origin: siteOrigin(rawHost, env.DEPLOY_ENV, () => siteUrl(target.tenant, env)),
          indexable: isIndexable(target, env.DEPLOY_ENV),
        }
      : null;
  },
);
