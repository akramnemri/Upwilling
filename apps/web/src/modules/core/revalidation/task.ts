import type { Payload, PayloadRequest, TaskConfig } from "payload";

import { getEnv } from "../../../lib/env";
import { getPayloadSettings } from "../../../lib/payload-settings";
import { TENANT_SLUGS, type TenantSlug } from "../tenancy/hosts";
import { revalidationSecret } from "./secret";
import { sendRevalidation } from "./send";
import { parseCacheTag } from "./tags";

export const REVALIDATE_TASK = "revalidate";

/**
 * Where a site's web container listens, seen from the worker: its Compose service name on the stack's private
 * network. Locally one dev server serves both sites on port 3000.
 */
export function webContainerUrl(site: TenantSlug): string {
  return getEnv().DEPLOY_ENV === "local" ? "http://localhost:3000" : `http://web-${site}:3000`;
}

/**
 * Tells one site's web container that cached content changed (01_ARCHITECTURE.md §5.4, Task 3.5b). Runs in the
 * worker; the cms container queues it from editorial hooks (`queueRevalidation`). If the container is down or
 * refuses, the job is retried (10 s, 20 s, 40 s, 80 s, 160 s, plan D6) and the site keeps serving the last good
 * version; after the last attempt the job stays « En erreur » in « Tâches de fond » and the cached data expires
 * on its own within the hour (content `PUBLISHED_PAGE_TTL_SECONDS`).
 */
export const revalidateTask: TaskConfig<"revalidate"> = {
  slug: REVALIDATE_TASK,
  label: "Rafraîchir le cache d'un site",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 10_000 } },
  inputSchema: [
    {
      name: "site",
      type: "select",
      required: true,
      options: TENANT_SLUGS.map((value) => ({ value, label: value })),
    },
    { name: "tags", type: "text", hasMany: true, required: true },
  ],
  handler: async ({ input }) => {
    await sendRevalidation({
      baseUrl: webContainerUrl(input.site),
      site: input.site,
      tags: input.tags,
      secret: revalidationSecret(getPayloadSettings().secret),
    });
    return { output: {} };
  },
};

/**
 * Queues one revalidation job per site named in `tags`. Inside the caller's transaction when `req` is given, so a
 * change that is rolled back queues nothing. Tags that are not ours are a programming error and throw.
 */
export async function queueRevalidation(
  payload: Payload,
  tags: readonly string[],
  options: { req?: PayloadRequest } = {},
): Promise<void> {
  const bySite = new Map<TenantSlug, Set<string>>();
  for (const tag of tags) {
    const parsed = parseCacheTag(tag);
    if (parsed === null) {
      throw new Error(`not a cache tag: ${tag}`);
    }
    const siteTags = bySite.get(parsed.tenant) ?? new Set<string>();
    siteTags.add(tag);
    bySite.set(parsed.tenant, siteTags);
  }
  for (const [site, siteTags] of bySite) {
    await payload.jobs.queue({
      task: REVALIDATE_TASK,
      input: { site, tags: [...siteTags] },
      ...(options.req === undefined ? {} : { req: options.req }),
    });
  }
}
