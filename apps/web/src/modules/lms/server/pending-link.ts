import { cookies } from "next/headers";

import { getPayloadSettings } from "../../../lib/payload-settings";
import { ACCOUNT_PATHS, forgetReturnPath, returnAfterLogin } from "../../core/server";
import { CLAIM_PATH } from "../enrollments/definitions";
import { hashToken } from "../enrollments/token";

/**
 * The secret of a personal link while the person logs in or signs up (Task 8.3, ADR-038): a cookie no script reads, sent to the
 * account pages of this site only. Never in an address, a form or a log. It proves nothing alone: claimEnrollment decides.
 */
const COOKIE = "uw-course-link";
/** Long enough to receive the sign-up email. After that, the link in the invitation still works. */
const LIFETIME_SECONDS = 24 * 60 * 60;

/** Route handlers and server actions only. False, and nothing kept, for what cannot be one of our links. */
export async function keepPendingLink(token: string | null): Promise<boolean> {
  if (token === null || hashToken(token) === null) {
    await forgetPendingLink();
    return false;
  }
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: getPayloadSettings().authCookies.secure,
    path: ACCOUNT_PATHS.account,
    maxAge: LIFETIME_SECONDS,
  });
  await returnAfterLogin(CLAIM_PATH);
  return true;
}

export const pendingLink = async (): Promise<string | null> =>
  (await cookies()).get(COOKIE)?.value ?? null;

export async function forgetPendingLink(): Promise<void> {
  (await cookies()).delete({ name: COOKIE, path: ACCOUNT_PATHS.account });
  await forgetReturnPath();
}
