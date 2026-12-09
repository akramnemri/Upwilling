import { describe, expect, it, vi } from "vitest";

import { turnstileKeys, verifyTurnstile, type TurnstileKeys } from "./turnstile";

const TEST_KEYS = turnstileKeys({});
// Synthetic, shaped like real keys.
const REAL_KEYS: TurnstileKeys = turnstileKeys({
  TURNSTILE_SITE_KEY: "0x4AAAAAAASyntheticSiteKey",
  TURNSTILE_SECRET_KEY: "0x4AAAAAAASyntheticSecretKey000000",
});
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeFetch(...responses: (Response | Error)[]) {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const response of responses) {
    if (response instanceof Error) {
      fetchImpl.mockRejectedValueOnce(response);
    } else {
      fetchImpl.mockResolvedValueOnce(response);
    }
  }
  return fetchImpl;
}

function sentBody(fetchImpl: ReturnType<typeof fakeFetch>, call = 0): URLSearchParams {
  return fetchImpl.mock.calls[call]?.[1]?.body as URLSearchParams;
}

const base = { token: TOKEN, action: "sign-up", hostname: "careerboost.example.test" };

describe("turnstileKeys", () => {
  it("falls back to Cloudflare's always-pass test keys, and recognises them when set", () => {
    expect(TEST_KEYS).toEqual({
      siteKey: "1x00000000000000000000AA",
      secretKey: "1x0000000000000000000000000000000AA",
      test: true,
    });
    expect(REAL_KEYS.test).toBe(false);
    expect(
      turnstileKeys({
        TURNSTILE_SITE_KEY: "2x00000000000000000000AB",
        TURNSTILE_SECRET_KEY: "2x0000000000000000000000000000000AA",
      }).test,
    ).toBe(true);
  });
});

describe("verifyTurnstile", () => {
  it("refuses a missing or oversized token without asking Cloudflare", async () => {
    const fetchImpl = fakeFetch();
    for (const token of ["", "x".repeat(2049)]) {
      expect(await verifyTurnstile({ ...base, token, keys: REAL_KEYS, fetchImpl })).toMatchObject({
        ok: false,
        reason: "failed",
      });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends the secret, the token, an idempotency key and the visitor IP as a form body", async () => {
    const fetchImpl = fakeFetch(answer({ success: true }));
    await verifyTurnstile({ ...base, keys: TEST_KEYS, remoteIp: "203.0.113.7", fetchImpl });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    const body = sentBody(fetchImpl);
    expect(body.get("secret")).toBe(TEST_KEYS.secretKey);
    expect(body.get("response")).toBe(TOKEN);
    expect(body.get("remoteip")).toBe("203.0.113.7");
    expect(body.get("idempotency_key")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("with the test keys, accepts Cloudflare's example.com answer without an action", async () => {
    const fetchImpl = fakeFetch(answer({ success: true, hostname: "example.com" }));
    expect(await verifyTurnstile({ ...base, keys: TEST_KEYS, fetchImpl })).toEqual({ ok: true });
    expect(sentBody(fetchImpl).has("remoteip")).toBe(false);
  });

  it("with real keys, needs the expected action and hostname", async () => {
    const good = { success: true, action: "sign-up", hostname: "careerboost.example.test" };
    expect(
      await verifyTurnstile({ ...base, keys: REAL_KEYS, fetchImpl: fakeFetch(answer(good)) }),
    ).toEqual({ ok: true });
    for (const wrong of [
      { ...good, action: "login" },
      { ...good, hostname: "evil.example.test" },
    ]) {
      expect(
        await verifyTurnstile({ ...base, keys: REAL_KEYS, fetchImpl: fakeFetch(answer(wrong)) }),
      ).toEqual({ ok: false, reason: "failed", detail: "action or hostname mismatch" });
    }
  });

  it("refuses what Cloudflare refuses, and reports its codes but never the token", async () => {
    const result = await verifyTurnstile({
      ...base,
      keys: REAL_KEYS,
      fetchImpl: fakeFetch(answer({ success: false, "error-codes": ["timeout-or-duplicate"] })),
    });
    expect(result).toEqual({ ok: false, reason: "failed", detail: "timeout-or-duplicate" });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("retries once with the same idempotency key when Cloudflare does not answer", async () => {
    const fetchImpl = fakeFetch(new Error("network down"), answer({ success: true }));
    expect(await verifyTurnstile({ ...base, keys: TEST_KEYS, fetchImpl })).toEqual({ ok: true });
    expect(sentBody(fetchImpl, 1).get("idempotency_key")).toBe(
      sentBody(fetchImpl, 0).get("idempotency_key"),
    );
  });

  it("is unavailable (and so refused, plan D2) after two outages or internal errors", async () => {
    for (const fetchImpl of [
      fakeFetch(answer({}, 503), answer({}, 502)),
      fakeFetch(
        answer({ success: false, "error-codes": ["internal-error"] }),
        answer({ success: false, "error-codes": ["internal-error"] }),
      ),
      fakeFetch(new DOMException("timed out", "TimeoutError"), new Error("network down")),
    ]) {
      expect(await verifyTurnstile({ ...base, keys: TEST_KEYS, fetchImpl })).toMatchObject({
        ok: false,
        reason: "unavailable",
      });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    }
  });
});
