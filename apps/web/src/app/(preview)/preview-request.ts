import { headers } from "next/headers";
import { cache } from "react";

import { getEnv } from "../../lib/env";
import { getPayloadClient } from "../../lib/payload-client";
import { findPagePreview, type PagePreview } from "../../modules/content/server";
import { resolveHost } from "../../modules/core";
import { currentUser } from "../../modules/core/server";

/**
 * The page to preview, for the staff member logged in on the admin host; null for anyone and anywhere else (Task
 * 5.1). Read once per request: the layout needs its site (brand colors), the page its content.
 */
export const requestedPreview = cache(async (id: string): Promise<PagePreview | null> => {
  // The proxy already refuses previews on the sites' hosts; checked again so this route is safe on its own.
  const target = resolveHost((await headers()).get("host"), getEnv().DEPLOY_ENV);
  if (target?.kind !== "admin") {
    return null;
  }
  return findPagePreview(await currentUser(await getPayloadClient()), id);
});
