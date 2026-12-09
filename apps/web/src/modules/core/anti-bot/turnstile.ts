import { randomUUID } from "node:crypto";

import { isTurnstileTestKey, type Env } from "../../../lib/env";

export { TURNSTILE_ACTIONS, TURNSTILE_FIELD, TURNSTILE_SCRIPT_URL } from "./constants";

/**
 * Cloudflare Turnstile, checked on the server (Task 3.4e, 02_CODING_STANDARDS.md "anti-bot on public forms").
 * Behaviour verified against Cloudflare's docs on 2026-12-09 (ADR-006 update): tokens are single use, valid
 * 5 minutes, at most 2048 characters; siteverify takes a form body and always answers JSON.
 */
export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Cloudflare's published always-pass test keys (plan D3: local, CI, recette until a real widget exists). */
const TEST_KEYS = {
  siteKey: "1x00000000000000000000AA",
  secretKey: "1x0000000000000000000000000000000AA",
} as const;

const MAX_TOKEN_LENGTH = 2048;
const TIMEOUT_MS = 5000;

export const TURNSTILE_FAILED_MESSAGE = "Vérification anti-robot échouée. Réessayez.";
export const TURNSTILE_UNAVAILABLE_MESSAGE =
  "La vérification anti-robot ne répond pas pour le moment. Réessayez dans quelques minutes.";

export type TurnstileKeys = { siteKey: string; secretKey: string; test: boolean };

/** The keys in use. env.ts makes sure production sites have real ones; elsewhere unset means the test keys. */
export function turnstileKeys(
  env: Pick<Env, "TURNSTILE_SITE_KEY" | "TURNSTILE_SECRET_KEY">,
): TurnstileKeys {
  if (env.TURNSTILE_SITE_KEY === undefined || env.TURNSTILE_SECRET_KEY === undefined) {
    return { ...TEST_KEYS, test: true };
  }
  return {
    siteKey: env.TURNSTILE_SITE_KEY,
    secretKey: env.TURNSTILE_SECRET_KEY,
    test: isTurnstileTestKey(env.TURNSTILE_SECRET_KEY),
  };
}

export type TurnstileResult =
  | { ok: true }
  /** `failed`: no token, or Cloudflare said no; `unavailable`: Cloudflare did not answer (plan D2: refused). */
  | { ok: false; reason: "failed" | "unavailable"; detail: string };

export interface VerifyTurnstileOptions {
  token: string;
  keys: TurnstileKeys;
  action: string;
  /** The hostname the visitor opened (the site's public address), compared with Cloudflare's answer. */
  hostname: string;
  /** The visitor's address when known; passed on to Cloudflare as a signal. */
  remoteIp?: string | undefined;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

type SiteverifyAnswer = {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
  "error-codes"?: unknown;
};

/**
 * Asks Cloudflare whether `token` is good. Retries once (same idempotency key, so it is not a replay) when
 * Cloudflare does not answer or reports an internal error. With the test keys Cloudflare answers for
 * "example.com" without an action, so the hostname and action are compared with real keys only.
 * `detail` carries Cloudflare's error codes for the log, never the token.
 */
export async function verifyTurnstile({
  token,
  keys,
  action,
  hostname,
  remoteIp,
  fetchImpl = fetch,
  timeoutMs = TIMEOUT_MS,
}: VerifyTurnstileOptions): Promise<TurnstileResult> {
  if (token === "" || token.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: "failed", detail: token === "" ? "no token" : "token too long" };
  }
  const body = new URLSearchParams({
    secret: keys.secretKey,
    response: token,
    idempotency_key: randomUUID(),
  });
  if (remoteIp !== undefined) {
    body.set("remoteip", remoteIp);
  }

  let lastProblem = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let answer: SiteverifyAnswer;
    try {
      const response = await fetchImpl(TURNSTILE_VERIFY_URL, {
        method: "POST",
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status >= 500) {
        lastProblem = `siteverify answered ${response.status}`;
        continue;
      }
      answer = (await response.json()) as SiteverifyAnswer;
    } catch (error) {
      lastProblem = error instanceof Error ? error.name : "siteverify request failed";
      continue;
    }
    const codes = Array.isArray(answer["error-codes"]) ? answer["error-codes"].map(String) : [];
    if (answer.success !== true) {
      if (codes.includes("internal-error")) {
        lastProblem = "internal-error";
        continue;
      }
      return { ok: false, reason: "failed", detail: codes.join(",") || "not successful" };
    }
    if (!keys.test && (answer.action !== action || answer.hostname !== hostname)) {
      return { ok: false, reason: "failed", detail: "action or hostname mismatch" };
    }
    return { ok: true };
  }
  return { ok: false, reason: "unavailable", detail: lastProblem };
}
