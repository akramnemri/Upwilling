"use server";

import { redirect } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { GENERIC_ERROR_MESSAGE, normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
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
 */

export type SignUpState =
  | { status: "idle" }
  | { status: "sent" }
  | { status: "error"; field?: "email" | "password"; message: string; email: string };

export type LogInState = { status: "idle" } | { status: "error"; message: string; email: string };

export type VerifyState = { status: "idle" } | { status: "verified" } | { status: "invalid" };

export type ForgotPasswordState =
  { status: "idle" } | { status: "sent" } | { status: "error"; message: string; email: string };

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

export async function signUpAction(
  _previous: SignUpState,
  formData: FormData,
): Promise<SignUpState> {
  const tenant = await requireSite();
  const email = text(formData, "email");
  try {
    const result = await signUp(
      await getPayloadClient(),
      { email, password: text(formData, "password") },
      { tenant, url: siteUrl(tenant, getEnv()) },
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
  const verified = await verifyEmail(await getPayloadClient(), text(formData, "token"));
  return { status: verified ? "verified" : "invalid" };
}

export async function forgotPasswordAction(
  _previous: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const tenant = await requireSite();
  const email = text(formData, "email");
  try {
    const result = await requestPasswordReset(
      await getPayloadClient(),
      { email },
      { tenant, url: siteUrl(tenant, getEnv()) },
    );
    return result.ok ? { status: "sent" } : { status: "error", message: result.message, email };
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
