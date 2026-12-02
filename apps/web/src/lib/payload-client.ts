import type { Payload } from "payload";

/**
 * The process's Payload instance (Payload caches it). Loaded on demand, so routes and containers that never
 * touch the database (liveness, /dev pages) never evaluate the Payload configuration.
 */
export async function getPayloadClient(): Promise<Payload> {
  const [{ getPayload }, { default: config }] = await Promise.all([
    import("payload"),
    import("@payload-config"),
  ]);
  return getPayload({ config });
}
