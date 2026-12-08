import { cookies, headers } from "next/headers";
import {
  createLocalReq,
  generateExpiredPayloadCookie,
  generatePayloadCookie,
  logoutOperation,
  type Payload,
  type TypedUser,
} from "payload";

/**
 * The session cookie of the public sites (Task 3.4b), written with the users collection's own cookie options
 * (domain, Secure, SameSite: payload.config.ts), so the admin and both sites read and clear the same cookie.
 */
function cookieSettings(payload: Payload) {
  const auth = payload.collections.users.config.auth;
  return {
    auth,
    cookiePrefix: payload.config.cookiePrefix,
    options: {
      httpOnly: true,
      path: "/",
      secure: auth.cookies.secure,
      sameSite: "lax" as const,
      ...(auth.cookies.domain === undefined ? {} : { domain: auth.cookies.domain }),
    },
  };
}

export async function setSessionCookie(
  payload: Payload,
  token: string,
  expiresAt: Date,
): Promise<void> {
  const { auth, cookiePrefix, options } = cookieSettings(payload);
  const cookie = generatePayloadCookie({
    collectionAuthConfig: auth,
    cookiePrefix,
    returnCookieAsObject: true,
    token,
  });
  (await cookies()).set(cookie.name, token, { ...options, expires: expiresAt });
}

/** The logged-in account of this request, or null. */
export async function currentUser(payload: Payload): Promise<TypedUser | null> {
  const { user } = await payload.auth({ headers: await headers() });
  return user ?? null;
}

/**
 * Ends the session: Payload forgets it server-side (the token stops working everywhere, even a copy), then the
 * cookie is cleared. Logging out on one site logs out of both and of the admin: they share the session.
 */
export async function logOut(payload: Payload): Promise<void> {
  const user = await currentUser(payload);
  if (user !== null) {
    const req = await createLocalReq({ user }, payload);
    await logoutOperation({ collection: payload.collections.users, req });
  }
  const { auth, cookiePrefix, options } = cookieSettings(payload);
  const expired = generateExpiredPayloadCookie({
    collectionAuthConfig: auth,
    cookiePrefix,
    returnCookieAsObject: true,
  });
  (await cookies()).set(expired.name, "", { ...options, expires: new Date(0) });
}
