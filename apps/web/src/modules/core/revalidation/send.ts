import { request } from "node:http";

import type { TenantSlug } from "../tenancy/hosts";
import { INTERNAL_REVALIDATE_PATH, internalWebHost } from "./tags";
import { REVALIDATE_SECRET_HEADER } from "./secret";

// A web container answers in milliseconds; past this it is down or stuck, and the job's retry takes over.
const REQUEST_TIMEOUT_MS = 5_000;

/**
 * Asks one web container to revalidate cache tags (01_ARCHITECTURE.md §5.4). Resolves when the container
 * answered 200; throws otherwise, so the job is retried.
 *
 * Node's `http` module rather than `fetch`: fetch does not let a caller set the Host header, and the
 * container recognizes the call by it (`web-<site>:3000`, core route rules).
 */
export function sendRevalidation(args: {
  /** Where the container listens: `http://web-<site>:3000` in a stack, the dev server locally. */
  baseUrl: string;
  site: TenantSlug;
  tags: readonly string[];
  secret: string;
  timeoutMs?: number;
}): Promise<void> {
  const url = new URL(INTERNAL_REVALIDATE_PATH, args.baseUrl);
  const body = JSON.stringify({ tags: args.tags });
  return new Promise((resolve, reject) => {
    const outgoing = request(
      url,
      {
        method: "POST",
        headers: {
          host: internalWebHost(args.site),
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          [REVALIDATE_SECRET_HEADER]: args.secret,
        },
        timeout: args.timeoutMs ?? REQUEST_TIMEOUT_MS,
      },
      (response) => {
        // Drained, not read: only the status matters, and the body never reaches the logs.
        response.resume();
        response.on("end", () => {
          if (response.statusCode === 200) {
            resolve();
          } else {
            reject(
              new Error(
                `revalidation refused by web-${args.site}: HTTP ${String(response.statusCode)}`,
              ),
            );
          }
        });
      },
    );
    outgoing.on("timeout", () => {
      outgoing.destroy(new Error(`revalidation timed out on web-${args.site}`));
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}
