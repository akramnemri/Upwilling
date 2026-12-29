import { cookies } from "next/headers";

import { getPayloadSettings } from "../../../lib/payload-settings";
import { ACCOUNT_PATHS } from "./paths";

/**
 * Where a login leads when the person was on their way to a page of their account (Task 8.3, ADR-038). Kept in a cookie our server
 * writes, never in an address: no link can choose the destination. The cookie is still input from the browser, so only a plain
 * path under /compte is followed; anything else, another site included, leads to the account.
 */
export type AccountPage = `${typeof ACCOUNT_PATHS.account}/${string}`;

const COOKIE = "uw-after-login";
const LIFETIME_SECONDS = 24 * 60 * 60;
/** No dot, colon, backslash, query or double slash. */
const PLAIN_PATH = /^\/compte(?:\/[a-z0-9-]+)+$/;

const isAccountPage = (value: string): value is AccountPage =>
  PLAIN_PATH.test(value) &&
  // The login and sign-up pages would only lead back to the login.
  !(Object.values(ACCOUNT_PATHS) as string[]).includes(value);

/** The page to open after a login. */
export async function pathAfterLogin(): Promise<string> {
  const kept = (await cookies()).get(COOKIE)?.value ?? "";
  return isAccountPage(kept) ? kept : ACCOUNT_PATHS.account;
}

/** For a server action or a route handler: pages cannot write cookies. */
export async function returnAfterLogin(path: AccountPage): Promise<void> {
  (await cookies()).set(COOKIE, path, {
    httpOnly: true,
    sameSite: "lax",
    secure: getPayloadSettings().authCookies.secure,
    path: ACCOUNT_PATHS.account,
    maxAge: LIFETIME_SECONDS,
  });
}

export async function forgetReturnPath(): Promise<void> {
  (await cookies()).delete({ name: COOKIE, path: ACCOUNT_PATHS.account });
}
