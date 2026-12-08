import { describe, expect, it, vi } from "vitest";

import type { Logger } from "../lib/logger";

import { createMaintenance } from "./maintenance";

function fakeLogger() {
  return { info: vi.fn(), warn: vi.fn() } as unknown as Logger & {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
  };
}

describe("createMaintenance", () => {
  it("runs on the first pass, then once per period", async () => {
    let clock = 0;
    const deleteExpiredRateLimits = vi.fn().mockResolvedValue(3);
    const logger = fakeLogger();
    const run = createMaintenance({
      loadPayload: () => Promise.resolve("payload"),
      logger,
      deleteExpiredRateLimits,
      everyMs: 1000,
      now: () => clock,
    });
    await run();
    clock = 999;
    await run();
    clock = 1000;
    await run();
    expect(deleteExpiredRateLimits).toHaveBeenCalledTimes(2);
    expect(deleteExpiredRateLimits).toHaveBeenCalledWith("payload");
    expect(logger.info).toHaveBeenCalledWith({ deleted: 3 }, expect.any(String));
  });

  it("never throws, and retries on the next pass after a failure", async () => {
    const deleteExpiredRateLimits = vi
      .fn()
      .mockRejectedValueOnce(new Error("database unavailable"))
      .mockResolvedValue(0);
    const logger = fakeLogger();
    const run = createMaintenance({
      loadPayload: () => Promise.resolve("payload"),
      logger,
      deleteExpiredRateLimits,
      everyMs: 60_000,
      now: () => 0,
    });
    await expect(run()).resolves.toBeUndefined();
    await run();
    expect(deleteExpiredRateLimits).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
