"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { GENERIC_ERROR_MESSAGE, normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import {
  TURNSTILE_ACTIONS,
  TURNSTILE_FAILED_MESSAGE,
  TURNSTILE_FIELD,
  TURNSTILE_UNAVAILABLE_MESSAGE,
  turnstileKeys,
  verifyTurnstile,
} from "../anti-bot";
import {
  clientIp,
  hitRateLimit,
  RATE_LIMITED_MESSAGE,
  RATE_LIMITS,
  type RateLimitRule,
  UNKNOWN_CLIENT,
} from "../rate-limit";
import { FEATURE_COPY } from "../features/definitions";
import { currentSiteFeatures } from "../features/site-features";
import { siteUrl } from "../tenancy/site-url";
import { requireSite } from "./current-site";
import { logIn } from "./login";
import { requestPasswordReset, resetPassword } from "./password-reset";
import { ACCOUNT_PATHS, PASSWORD_CHANGED_PARAM } from "./paths";
import { logOut, setSessionCookie } from "./session";
import { signUp } from "./sign-up";
import { verifyEmail } from "./verify-email";

/**
 * Server actions of the account pages (Task 3.4b). Thin: they read the form, find the site from the Host header
 * (never from the form), call the account services and turn the outcome into what the page shows. Next.js
 * refuses an action whose Origin does not match the host (CSRF). Personal data is never logged.
 * Each action first counts the visitor's attempt per IP (Task 3.4d, `RATE_LIMITS`).
 */

export type SignUpState =
  | { status: "idle" }
  | { status: "sent" }
  | { status: "error"; field?: "email" | "password"; message: string; email: string };

export type LogInState = { status: "idle" } | { status: "error"; message: string; email: string };

export type VerifyState =
  | { status: "idle" }
  | { status: "verified" }
  | { status: "invalid" }
  | { status: "error"; message: string };

export type ForgotPasswordState =
  | { status: "idle" }
  | { status: "sent" }
  | { status: "error"; field?: "email"; message: string; email: string };

export type ResetPasswordState =
  | { status: "idle" }
  | { status: "invalidLink" }
  | { status: "error"; field?: "password"; message: string };

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function logFailure(operation: string, error: unknown): void {
  getLogger().error({ operation, err: normalizeError(error) }, "account action failed");
}

/**
 * Asks Cloudflare about the form's Turnstile token (Task 3.4e). Returns the French message to show when refused.
 * A Cloudflare outage refuses too (plan D2): sign-ups wait rather than letting bots through.
 */
async function turnstileProblem(formData: FormData, siteAddress: string): Promise<string | null> {
  const ip = clientIp(await headers());
  const result = await verifyTurnstile({
    token: text(formData, TURNSTILE_FIELD),
    keys: turnstileKeys(getEnv()),
    action: TURNSTILE_ACTIONS.signUp,
    hostname: new URL(siteAddress).hostname,
    remoteIp: ip === UNKNOWN_CLIENT ? undefined : ip,
  });
  if (result.ok) {
    return null;
  }
  getLogger().warn(
    { operation: "accounts.signUp", reason: result.reason, detail: result.detail },
    "sign-up refused by the anti-bot check",
  );
  return result.reason === "unavailable" ? TURNSTILE_UNAVAILABLE_MESSAGE : TURNSTILE_FAILED_MESSAGE;
}

/** Counts this attempt against the visitor's IP; true when over the limit. */
async function overLimit(rule: RateLimitRule): Promise<boolean> {
  const result = await hitRateLimit(await getPayloadClient(), rule, clientIp(await headers()));
  return !result.allowed;
}

export async function signUpAction(
  _previous: SignUpState,
  formData: FormData,
): Promise<SignUpState> {
  const tenant = await requireSite();
  const email = text(formData, "email");
  try {
    if (await overLimit(RATE_LIMITS.signUp)) {
      return { status: "error", message: RATE_LIMITED_MESSAGE, email };
    }
    // Kill switch (Task 3.5c), read from the database: off means off at once, even if the page was cached.
    if (!(await currentSiteFeatures(tenant)).signUp) {
      return { status: "error", message: FEATURE_COPY.signUp.offMessage, email };
    }
    const url = siteUrl(tenant, getEnv());
    const problem = await turnstileProblem(formData, url);
    if (problem !== null) {
      return { status: "error", message: problem, email };
    }
    const result = await signUp(
      await getPayloadClient(),
      { email, password: text(formData, "password") },
      { tenant, url },
    );
    return result.ok
      ? { status: "sent" }
      : { status: "error", field: result.field, message: result.message, email };
  } catch (error) {
    logFailure("accounts.signUp", error);
    return { status: "error", message: GENERIC_ERROR_MESSAGE, email };
  }
}

export async function logInAction(_previous: LogInState, formData: FormData): Promise<LogInState> {
  await requireSite();
  const email = text(formData, "email");
  let loggedIn = false;
  try {
    if (await overLimit(RATE_LIMITS.logIn)) {
      return { status: "error", message: RATE_LIMITED_MESSAGE, email };
    }
    const payload = await getPayloadClient();
    const result = await logIn(payload, { email, password: text(formData, "password") });
    if (!result.ok) {
      return { status: "error", message: result.message, email };
    }
    await setSessionCookie(payload, result.token, result.expiresAt);
    loggedIn = true;
  } catch (error) {
    logFailure("accounts.logIn", error);
    return { status: "error", message: GENERIC_ERROR_MESSAGE, email };
  }
  // Outside the try: redirect() works by throwing.
  if (loggedIn) {
    redirect(ACCOUNT_PATHS.account);
  }
  return { status: "idle" };
}

export async function logOutAction(): Promise<void> {
  await requireSite();
  await logOut(await getPayloadClient());
  redirect(ACCOUNT_PATHS.login);
}

export async function verifyEmailAction(
  _previous: VerifyState,
  formData: FormData,
): Promise<VerifyState> {
  await requireSite();
  try {
    if (await overLimit(RATE_LIMITS.verifyEmail)) {
      return { status: "error", message: RATE_LIMITED_MESSAGE };
    }
    const verified = await verifyEmail(await getPayloadClient(), text(formData, "token"));
    return { status: verified ? "verified" : "invalid" };
  } catch (error) {
    logFailure("accounts.verifyEmail", error);
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }
}

export async function forgotPasswordAction(
  _previous: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const tenant = await requireSite();
  const email = text(formData, "email");
  try {
    if (await overLimit(RATE_LIMITS.forgotPassword)) {
      return { status: "error", message: RATE_LIMITED_MESSAGE, email };
    }
    const result = await requestPasswordReset(
      await getPayloadClient(),
      { email },
      { tenant, url: siteUrl(tenant, getEnv()) },
    );
    return result.ok
      ? { status: "sent" }
      : { status: "error", field: "email", message: result.message, email };
  } catch (error) {
    logFailure("accounts.forgotPassword", error);
    return { status: "error", message: GENERIC_ERROR_MESSAGE, email };
  }
}

export async function resetPasswordAction(
  _previous: ResetPasswordState,
  formData: FormData,
): Promise<ResetPasswordState> {
  await requireSite();
  let changed = false;
  try {
    if (await overLimit(RATE_LIMITS.resetPassword)) {
      return { status: "error", message: RATE_LIMITED_MESSAGE };
    }
    const result = await resetPassword(await getPayloadClient(), {
      token: text(formData, "token"),
      password: text(formData, "password"),
    });
    if (!result.ok) {
      return result.reason === "invalidLink"
        ? { status: "invalidLink" }
        : { status: "error", field: "password", message: result.message };
    }
    changed = true;
  } catch (error) {
    logFailure("accounts.resetPassword", error);
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }
  // Outside the try: redirect() works by throwing. D2: log in with the new password.
  if (changed) {
    redirect(`${ACCOUNT_PATHS.login}?${PASSWORD_CHANGED_PARAM}=1`);
  }
  return { status: "idle" };
}
