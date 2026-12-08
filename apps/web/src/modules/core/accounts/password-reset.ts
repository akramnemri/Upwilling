import {
  APIError,
  ValidationError,
  type CollectionAfterOperationHook,
  type CollectionBeforeOperationHook,
  type Payload,
  type PayloadRequest,
} from "payload";
import { z } from "zod";

import { getEnv } from "../../../lib/env";
import { queueEmail } from "../../notifications";
import { hitRateLimit, RATE_LIMITED_MESSAGE, RATE_LIMITS } from "../rate-limit";
import { TENANT_SLUGS, type TenantSlug } from "../tenancy/hosts";
import { adminUrl } from "../tenancy/site-url";
import { ACCOUNT_PATHS } from "./paths";
import { passwordProblem } from "./password";
import { isPayloadError } from "./payload-errors";
import { normalizeEmail } from "./sign-up";

/** How long a reset link works (Task 3.4c): one hour, once. */
export const RESET_LINK_LIFETIME_MS = 60 * 60 * 1000;

/** Payload's tokens: 20 random bytes in hex. Anything else cannot match, so the database is not asked. */
const TOKEN_PATTERN = /^[0-9a-f]{40}$/;

const emailSchema = z.email().max(254);

/** Where a reset was asked: the email comes from that site and links back to it. */
export type ResetSite = { tenant: TenantSlug; url: string };

// Request context key the site flow sets (server code only: a REST client cannot set req.context). Without it,
// the request came through Payload's own endpoint, i.e. the admin's « forgot password » page.
const RESET_SITE_CONTEXT = "passwordResetSite";

const resetSiteSchema = z.object({ tenant: z.enum(TENANT_SLUGS), url: z.url() });

/** The site whose email and link a reset uses; the academy's name for a reset asked from the admin (D3). */
const ADMIN_RESET_SENDER: TenantSlug = "upwilling";

export type RequestResetResult = { ok: true } | { ok: false; message: string };

/**
 * « Forgot password » on a site (TR-02, Task 3.4c). The answer is the same whether or not an account exists:
 * only the mailbox owner learns it, from the email. Payload creates the token; the collection hooks below queue
 * the email (ADR-007) with a link to this site.
 */
export async function requestPasswordReset(
  payload: Payload,
  input: { email: string },
  site: ResetSite,
): Promise<RequestResetResult> {
  const email = normalizeEmail(input.email);
  if (!emailSchema.safeParse(email).success) {
    return { ok: false, message: "Saisissez une adresse e-mail valide." };
  }
  try {
    // System operation: the visitor may not read accounts. Payload answers nothing about the address.
    await payload.forgotPassword({
      collection: "users",
      data: { email },
      overrideAccess: true,
      context: { [RESET_SITE_CONTEXT]: site },
    });
  } catch (error) {
    // Too many requests for this address (hook below): the same answer, so nothing tells whether it exists.
    if (!(isPayloadError(error, "APIError") && error.status === TOO_MANY_REQUESTS)) {
      throw error;
    }
  }
  return { ok: true };
}

export type ResetPasswordResult =
  | { ok: true }
  | { ok: false; reason: "invalidLink" }
  | { ok: false; reason: "password"; message: string };

/**
 * Sets a new password with the token from the reset email (Task 3.4c). Payload checks the token (unknown, used
 * or expired: refused), unlocks the account and ends all its sessions; the hooks below check the password rule
 * and mark the address verified (D1). The visitor then logs in (D2): the session Payload opens is not used.
 */
export async function resetPassword(
  payload: Payload,
  input: { token: string; password: string },
): Promise<ResetPasswordResult> {
  if (!TOKEN_PATTERN.test(input.token)) {
    return { ok: false, reason: "invalidLink" };
  }
  const problem = passwordProblem(input.password);
  if (problem !== null) {
    return { ok: false, reason: "password", message: problem };
  }
  try {
    // System operation: the token is the visitor's proof, checked by Payload.
    await payload.resetPassword({
      collection: "users",
      data: { token: input.token, password: input.password },
      overrideAccess: true,
    });
    return { ok: true };
  } catch (error) {
    // Payload answers an unknown, used or expired token with 403 ("Token is either invalid or has expired").
    if (isPayloadError(error, "APIError") && error.status === 403) {
      return { ok: false, reason: "invalidLink" };
    }
    throw error;
  }
}

const TOO_MANY_REQUESTS = 429;

/**
 * users `beforeOperation` (Task 3.4c), for both the sites and the admin:
 * - forgotPassword: Payload must not send its email inline (it would bypass the queue and link to the request's
 *   Host); `afterResetOperation` queues ours. At most one request per address per minute and five per hour
 *   (Task 3.4d): Payload's own interval only works when Payload sends the email, and each request replaces the
 *   previous link, so without a limit anyone could keep cancelling someone else's link. Counted whether or not
 *   an account exists, so the limit reveals nothing.
 * - resetPassword: the password rule (12–256 characters). Payload's reset skips `beforeValidate`, where the rule
 *   lives for creates and updates.
 */
export const beforeResetOperation: CollectionBeforeOperationHook = async ({ args, operation }) => {
  if (operation === "forgotPassword") {
    const email = normalizeEmail(String(args.data?.email ?? ""));
    for (const rule of [RATE_LIMITS.resetRequestPerMinute, RATE_LIMITS.resetRequestPerHour]) {
      if (!(await hitRateLimit(args.req.payload, rule, email)).allowed) {
        throw new APIError(RATE_LIMITED_MESSAGE, TOO_MANY_REQUESTS);
      }
    }
    return { ...args, disableEmail: true };
  }
  if (operation === "resetPassword") {
    const password: unknown = args.data?.password;
    const problem = typeof password === "string" ? passwordProblem(password) : null;
    if (problem !== null) {
      throw new ValidationError({
        collection: "users",
        errors: [{ path: "password", message: problem }],
      });
    }
  }
  return args;
};

/**
 * users `afterOperation` (Task 3.4c), in the operation's transaction:
 * - forgotPassword: queues the reset email when an account exists (Payload returns its token, null otherwise);
 * - resetPassword: the link reached the mailbox, so the address is confirmed (D1).
 */
export const afterResetOperation: CollectionAfterOperationHook = async (hookArgs) => {
  if (hookArgs.operation === "forgotPassword") {
    const token = hookArgs.result;
    const { req } = hookArgs.args;
    if (typeof token === "string" && token !== "") {
      const email = normalizeEmail(String(hookArgs.args.data.email ?? ""));
      await queueResetEmail(req, email, token);
    }
    return token;
  }
  if (hookArgs.operation === "resetPassword") {
    const user = hookArgs.result.user as { id: number | string; _verified?: boolean | null };
    if (user._verified !== true) {
      // System write: only the verified flag of the account the token belongs to.
      await hookArgs.args.req.payload.update({
        collection: "users",
        id: user.id,
        data: { _verified: true },
        overrideAccess: true,
        depth: 0,
        req: hookArgs.args.req,
      });
    }
  }
  return hookArgs.result;
};

async function queueResetEmail(req: PayloadRequest, email: string, token: string): Promise<void> {
  const fromSite = resetSiteSchema.safeParse(req.context[RESET_SITE_CONTEXT]);
  const encoded = encodeURIComponent(token);
  if (fromSite.success) {
    await queueEmail(
      req.payload,
      {
        to: email,
        template: "resetPassword",
        site: fromSite.data.tenant,
        url: `${fromSite.data.url}${ACCOUNT_PATHS.resetPassword}?token=${encoded}`,
      },
      { req },
    );
    return;
  }
  // Payload's own endpoint (the admin's page): the admin's reset page, at the configured address.
  const { config } = req.payload;
  await queueEmail(
    req.payload,
    {
      to: email,
      template: "resetPassword",
      site: ADMIN_RESET_SENDER,
      url: `${adminUrl(getEnv())}${config.routes.admin}${config.admin.routes.reset}/${encoded}`,
    },
    { req },
  );
}
