import { revalidateTag } from "next/cache";

import { getEnv } from "../../../../lib/env";
import { withErrorHandling } from "../../../../lib/http/route-handler";
import { getPayloadSettings } from "../../../../lib/payload-settings";
import { handleRevalidateRequest } from "../../../../modules/core/server";
import { roleFromEnv } from "../../../../modules/core";

/**
 * Called by the worker over the stack's private network after an edit (01_ARCHITECTURE.md §5.4, Task 3.5b).
 * `"max"` marks the data stale rather than deleting it (plan D3): the next visitor still gets the last good
 * version while the fresh one is read, so a failing database never takes a page offline.
 */
export const POST = withErrorHandling("core.revalidate", (request) =>
  handleRevalidateRequest(request, {
    role: roleFromEnv(getEnv()),
    payloadSecret: getPayloadSettings().secret,
    revalidate: (tag) => {
      revalidateTag(tag, "max");
    },
  }),
);
