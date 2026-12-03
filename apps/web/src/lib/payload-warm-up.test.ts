import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const warn = vi.fn();
vi.mock("./logger", () => ({ getLogger: () => ({ warn }) }));
vi.mock("./payload-client", () => ({ getPayloadClient: vi.fn() }));

const { warmUpPayload } = await import("./payload-warm-up");

const WITH_DATABASE = { DATABASE_URL: "postgres://app@postgres:5432/app" };

describe("warmUpPayload", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PHASE", "phase-production-server");
    warn.mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("starts Payload in a production server that uses the database", async () => {
    const load = vi.fn().mockResolvedValue({});
    await warmUpPayload(WITH_DATABASE, load);
    expect(load).toHaveBeenCalledOnce();
    expect(warn).not.toHaveBeenCalled();
  });

  it("does nothing without DATABASE_URL", () => {
    const load = vi.fn();
    expect(warmUpPayload({}, load)).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it("does nothing during next build or in development", () => {
    const load = vi.fn();
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    expect(warmUpPayload(WITH_DATABASE, load)).toBeUndefined();
    vi.stubEnv("NEXT_PHASE", "phase-development-server");
    vi.stubEnv("NODE_ENV", "development");
    expect(warmUpPayload(WITH_DATABASE, load)).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it("logs a failed start instead of throwing", async () => {
    const load = vi.fn().mockRejectedValue(new Error("connection refused"));
    await expect(warmUpPayload(WITH_DATABASE, load)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ operation: "startup.payloadWarmUp" });
  });
});
