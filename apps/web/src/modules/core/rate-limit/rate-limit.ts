import { createHmac } from "node:crypto";

import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

/**
 * Rate limits (Task 3.4d, 02_CODING_STANDARDS.md): fixed windows counted in PostgreSQL (`rate_limits`, migration
 * 20261208_160000), shared by every container and kept across restarts. No Redis (ADR-007).
 *
 * The counter is written outside any transaction on purpose: a limited operation usually fails right after the
 * check, and a rolled-back transaction would also roll back the hit, so the limit would never be reached.
 */
export type RateLimitRule = {
  /** Stable name, part of the key: changing it starts every count again. */
  name: string;
  limit: number;
  windowMs: number;
};

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Plan D2. Per visitor IP on the site forms; per email address on reset requests (sites and admin). The public forms
 * (Tasks 5.4, 6.3) count valid messages only: a visitor correcting a field is not an attempt.
 */
export const RATE_LIMITS = {
  logIn: { name: "login:ip", limit: 10, windowMs: 10 * MINUTE },
  signUp: { name: "sign-up:ip", limit: 5, windowMs: HOUR },
  forgotPassword: { name: "forgot-password:ip", limit: 5, windowMs: HOUR },
  resetPassword: { name: "reset-password:ip", limit: 10, windowMs: 10 * MINUTE },
  verifyEmail: { name: "verify-email:ip", limit: 10, windowMs: 10 * MINUTE },
  contactForm: { name: "contact-form:ip", limit: 10, windowMs: HOUR },
  volunteerForm: { name: "volunteer-form:ip", limit: 10, windowMs: HOUR },
  inCompanyRequestForm: { name: "in-company-request-form:ip", limit: 10, windowMs: HOUR },
  seatReservation: { name: "seat-reservation:ip", limit: 20, windowMs: HOUR },
  // Task 5.5: each attempt may open a payment page at Stripe.
  membershipPayment: { name: "membership-payment:ip", limit: 20, windowMs: HOUR },
  // Task 5.6: pages of small amounts attract people testing stolen cards. The second one counts the whole site (its subject is
  // the site): a brake for an attack from many addresses, at the price of closing donations until the hour ends.
  donationPayment: { name: "donation-payment:ip", limit: 5, windowMs: HOUR },
  donationPaymentSite: { name: "donation-payment:site", limit: 60, windowMs: HOUR },
  // Task 7.1: each order holds up to MAX_SEATS_PER_ORDER seats, and each attempt may open a payment page at Stripe.
  companyOrder: { name: "company-order:ip", limit: 10, windowMs: HOUR },
  // Task 8.2: opening the access of a personal link.
  courseAccess: { name: "course-access:ip", limit: 20, windowMs: 10 * MINUTE },
  // Task 8.3: per account, not per IP: a whole class may share one.
  lessonProgress: { name: "lesson-progress:account", limit: 120, windowMs: 10 * MINUTE },
  // Task 7.2: against guessing codes. Counts every submission that carries one, so buyers need some room.
  promoCode: { name: "promo-code:ip", limit: 30, windowMs: HOUR },
  // Task 7.5: not a limit. Counts one opening of the order form per buyer, session and day, without keeping who (ADR-040).
  orderFormOpened: { name: "order-form-opened:buyer-session", limit: 1, windowMs: 24 * HOUR },
  resetRequestPerMinute: { name: "reset-request:address:minute", limit: 1, windowMs: MINUTE },
  resetRequestPerHour: { name: "reset-request:address:hour", limit: 5, windowMs: HOUR },
} as const satisfies Record<string, RateLimitRule>;

/** French message for a visitor who hit a limit. */
export const RATE_LIMITED_MESSAGE = "Trop de tentatives. Réessayez dans quelques minutes.";

export type RateLimitResult = { allowed: boolean; hits: number };

type SqlClient = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

function client(payload: Payload): SqlClient {
  // The Postgres adapter's Drizzle instance, outside any request transaction (see above).
  return (payload.db as unknown as { drizzle: SqlClient }).drizzle;
}

/**
 * The stored key: an HMAC of the rule and the subject (an IP or an email address), so the table never holds
 * personal data in clear. Keyed with Payload's secret, so the hashes cannot be recomputed from a guessed list.
 */
export function rateLimitKey(secret: string, rule: RateLimitRule, subject: string): string {
  return createHmac("sha256", secret).update(`${rule.name}\n${subject}`).digest("hex");
}

/**
 * Counts one attempt by `subject` under `rule` and says whether it is within the limit. Every attempt counts,
 * also the refused ones, so hammering does not open the next window early.
 */
export async function hitRateLimit(
  payload: Payload,
  rule: RateLimitRule,
  subject: string,
  now: Date = new Date(),
): Promise<RateLimitResult> {
  const windowStart = new Date(Math.floor(now.getTime() / rule.windowMs) * rule.windowMs);
  const expiresAt = new Date(windowStart.getTime() + rule.windowMs);
  const key = rateLimitKey(payload.secret, rule, subject);
  const { rows } = await client(payload).execute(sql`
    INSERT INTO "rate_limits" ("key", "window_start", "hits", "expires_at")
    VALUES (${key}, ${windowStart.toISOString()}::timestamptz, 1, ${expiresAt.toISOString()}::timestamptz)
    ON CONFLICT ("key") DO UPDATE SET
      "hits" = CASE WHEN "rate_limits"."window_start" = EXCLUDED."window_start"
        THEN "rate_limits"."hits" + 1 ELSE 1 END,
      "window_start" = EXCLUDED."window_start",
      "expires_at" = EXCLUDED."expires_at"
    RETURNING "hits"`);
  const hits = Number((rows[0] as { hits?: unknown } | undefined)?.hits ?? Number.NaN);
  if (!Number.isFinite(hits)) {
    throw new Error("rate_limits returned no hit count");
  }
  return { allowed: hits <= rule.limit, hits };
}

/** Deletes the rows whose window is over (worker, daily). Returns how many went. */
export async function deleteExpiredRateLimits(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const { rows } = await client(payload).execute(sql`
    DELETE FROM "rate_limits" WHERE "expires_at" < ${now.toISOString()}::timestamptz RETURNING 1`);
  return rows.length;
}
