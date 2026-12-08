import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  deleteExpiredRateLimits,
  hitRateLimit,
  rateLimitKey,
  type RateLimitRule,
} from "../../src/modules/core/rate-limit";
import config from "../../src/payload.config";

// The rate-limit store (Task 3.4d) against a real database: fixed windows, concurrent hits, hashed keys, cleanup.
let payload: Payload;

type Db = { execute: (query: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
const db = () => (payload.db as unknown as { drizzle: Db }).drizzle;

const RULE: RateLimitRule = { name: "test:ip", limit: 3, windowMs: 60_000 };
const T0 = new Date("2026-12-08T10:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
}, 120_000);

beforeEach(async () => {
  await db().execute(sql`DELETE FROM "rate_limits"`);
});

afterAll(async () => {
  await payload.destroy();
});

describe("hitRateLimit", () => {
  it("allows up to the limit in a window, refuses after, and starts again in the next window", async () => {
    const results = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      results.push(await hitRateLimit(payload, RULE, "192.0.2.1", at(attempt * 1000)));
    }
    expect(results.map((result) => result.allowed)).toEqual([true, true, true, false, false]);
    expect(await hitRateLimit(payload, RULE, "192.0.2.1", at(60_000))).toEqual({
      allowed: true,
      hits: 1,
    });
  });

  it("counts each subject and each rule apart", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await hitRateLimit(payload, RULE, "192.0.2.1", T0);
    }
    expect((await hitRateLimit(payload, RULE, "192.0.2.2", T0)).allowed).toBe(true);
    expect((await hitRateLimit(payload, { ...RULE, name: "other" }, "192.0.2.1", T0)).allowed).toBe(
      true,
    );
    expect((await hitRateLimit(payload, RULE, "192.0.2.1", T0)).allowed).toBe(false);
  });

  it("counts concurrent hits exactly", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => hitRateLimit(payload, RULE, "192.0.2.9", T0)),
    );
    expect(results.filter((result) => result.allowed)).toHaveLength(RULE.limit);
    expect(Math.max(...results.map((result) => result.hits))).toBe(20);
  });

  it("stores a keyed hash, never the address itself", async () => {
    await hitRateLimit(payload, RULE, "personne@example.test", T0);
    const { rows } = await db().execute(sql`SELECT "key" FROM "rate_limits"`);
    expect(rows).toEqual([{ key: rateLimitKey(payload.secret, RULE, "personne@example.test") }]);
    expect(JSON.stringify(rows)).not.toContain("example.test");
  });
});

describe("deleteExpiredRateLimits", () => {
  it("deletes only the rows whose window is over", async () => {
    await hitRateLimit(payload, RULE, "192.0.2.1", T0);
    await hitRateLimit(
      payload,
      { ...RULE, name: "test:hour", windowMs: 3_600_000 },
      "192.0.2.1",
      T0,
    );
    expect(await deleteExpiredRateLimits(payload, at(61_000))).toBe(1);
    const { rows } = await db().execute(sql`SELECT count(*)::int AS "n" FROM "rate_limits"`);
    expect(rows[0]).toEqual({ n: 1 });
  });
});
