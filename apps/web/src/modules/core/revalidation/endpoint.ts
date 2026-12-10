import { AppError } from "../../../lib/errors";
import { NO_STORE } from "../../../lib/http/route-handler";
import { getLogger } from "../../../lib/logger";
import { requestIdFrom } from "../../../lib/request-id";
import type { AppRole } from "../routing/route-rules";
import { isValidRevalidationSecret, REVALIDATE_SECRET_HEADER } from "./secret";
import { parseCacheTag } from "./tags";

// One edit names a handful of tags; anything far above is not a call from our worker.
const MAX_TAGS = 50;

const invalidRequest = () => new AppError("BAD_REQUEST", "Requête invalide.", { status: 400 });

/**
 * The internal revalidation endpoint of a web container (01_ARCHITECTURE.md §5.4, Task 3.5b). The route rules
 * already keep it off every public host; this checks the shared secret, then accepts only well-formed tags of
 * the container's own site, and marks them stale. Dependencies are passed in so the checks can be tested
 * without a Next.js server.
 */
export async function handleRevalidateRequest(
  request: Request,
  deps: {
    role: AppRole;
    payloadSecret: string;
    /** Next.js' `revalidateTag(tag, "max")` in the route; a spy in tests. */
    revalidate: (tag: string) => void;
  },
): Promise<Response> {
  if (
    !isValidRevalidationSecret(request.headers.get(REVALIDATE_SECRET_HEADER), deps.payloadSecret)
  ) {
    throw new AppError("UNAUTHORIZED", "Accès refusé.", { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw invalidRequest();
  }
  const tags = typeof body === "object" && body !== null && "tags" in body ? body.tags : null;
  if (!Array.isArray(tags) || tags.length === 0 || tags.length > MAX_TAGS) {
    throw invalidRequest();
  }
  const accepted: string[] = [];
  for (const tag of tags) {
    const parsed = parseCacheTag(tag);
    // A web container only holds its own site's data: another site's tag means a misrouted call.
    if (parsed === null || (deps.role.kind === "web" && parsed.tenant !== deps.role.site)) {
      throw invalidRequest();
    }
    accepted.push(tag as string);
  }
  for (const tag of accepted) {
    deps.revalidate(tag);
  }
  getLogger()
    .child({ requestId: requestIdFrom(request.headers), operation: "core.revalidate" })
    .info({ tags: accepted }, "cache tags marked stale");
  return Response.json({ revalidated: accepted.length }, { headers: NO_STORE });
}
