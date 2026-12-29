import { describe, expect, it, vi } from "vitest";

import type { Logger } from "../lib/logger";

import { createMaintenance } from "./maintenance";

function fakeLogger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn() } as unknown as Logger & {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
  };
}

const loadPayload = () => Promise.resolve("payload");

describe("createMaintenance", () => {
  it("runs every step on the first pass, then once per period", async () => {
    let clock = 0;
    const rateLimits = vi.fn().mockResolvedValue(3);
    const oldJobs = vi.fn().mockResolvedValue(2);
    const logger = fakeLogger();
    const run = createMaintenance({
      loadPayload,
      logger,
      steps: [
        { name: "rate-limits", run: rateLimits },
        { name: "old-jobs", run: oldJobs },
      ],
      everyMs: 1000,
      now: () => clock,
    });
    await run();
    clock = 999;
    await run();
    clock = 1000;
    await run();
    expect(rateLimits).toHaveBeenCalledTimes(2);
    expect(oldJobs).toHaveBeenCalledTimes(2);
    expect(oldJobs).toHaveBeenCalledWith("payload");
    expect(logger.info).toHaveBeenCalledWith({ step: "old-jobs", handled: 2 }, expect.any(String));
  });

  it("never throws: a failed step does not stop the others and the pass is retried", async () => {
    const failing = vi
      .fn()
      .mockRejectedValueOnce(new Error("database unavailable"))
      .mockResolvedValue(0);
    const other = vi.fn().mockResolvedValue(1);
    const logger = fakeLogger();
    const run = createMaintenance({
      loadPayload,
      logger,
      steps: [
        { name: "failing", run: failing },
        { name: "other", run: other },
      ],
      everyMs: 60_000,
      now: () => 0,
    });
    await expect(run()).resolves.toBeUndefined();
    expect(other).toHaveBeenCalledTimes(1);
    await run();
    expect(failing).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("skips the pass when Payload cannot start, without throwing", async () => {
    const step = vi.fn();
    const logger = fakeLogger();
    const run = createMaintenance({
      loadPayload: () => Promise.reject(new Error("database down")),
      logger,
      steps: [{ name: "step", run: step }],
      everyMs: 1000,
    });
    await expect(run()).resolves.toBeUndefined();
    expect(step).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("waits `retryMs` after a failure", async () => {
    let clock = 0;
    const step = vi.fn().mockRejectedValueOnce(new Error("unreachable")).mockResolvedValue(1);
    const run = createMaintenance({
      loadPayload,
      logger: fakeLogger(),
      steps: [{ name: "copy", run: step }],
      everyMs: 10_000,
      retryMs: 1000,
      now: () => clock,
    });
    await run();
    clock = 999;
    await run();
    expect(step).toHaveBeenCalledTimes(1);
    clock = 1000;
    await run();
    clock = 10_999;
    await run();
    expect(step).toHaveBeenCalledTimes(2);
  });
});
