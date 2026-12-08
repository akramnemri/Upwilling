import type { Payload, TypedUser } from "payload";

import { isPayloadError } from "./payload-errors";
import { normalizeEmail } from "./sign-up";

export type LoginResult =
  { ok: true; token: string; expiresAt: Date; user: TypedUser } | { ok: false; message: string };

export const LOGIN_MESSAGES = {
  invalid: "Adresse e-mail ou mot de passe incorrect.",
  locked:
    "Trop de tentatives de connexion : ce compte est bloqué pendant 10 minutes. Réessayez ensuite, ou choisissez un nouveau mot de passe avec « Mot de passe oublié ? ».",
  unverified:
    "Confirmez d'abord votre adresse e-mail : ouvrez le lien reçu par e-mail. Pour le recevoir à nouveau, inscrivez-vous une nouvelle fois avec la même adresse.",
} as const;

/**
 * Checks an email and password (Task 3.4b) with Payload's own rules: 5 failed attempts lock the account for
 * 10 minutes, and an unverified account cannot log in. Payload checks the password before the verification, so
 * the « unverified » answer is only given to someone who knows the password.
 */
export async function logIn(
  payload: Payload,
  input: { email: string; password: string },
): Promise<LoginResult> {
  const email = normalizeEmail(input.email);
  if (email === "" || input.password === "") {
    return { ok: false, message: LOGIN_MESSAGES.invalid };
  }
  try {
    const result = await payload.login({
      collection: "users",
      data: { email, password: input.password },
      depth: 0,
    });
    if (result.token === undefined || result.exp === undefined || result.user === undefined) {
      throw new Error("Payload returned no session token");
    }
    return {
      ok: true,
      token: result.token,
      expiresAt: new Date(result.exp * 1000),
      user: result.user,
    };
  } catch (error) {
    if (isPayloadError(error, "AuthenticationError")) {
      return { ok: false, message: LOGIN_MESSAGES.invalid };
    }
    if (isPayloadError(error, "LockedAuth")) {
      return { ok: false, message: LOGIN_MESSAGES.locked };
    }
    if (isPayloadError(error, "UnverifiedEmail")) {
      return { ok: false, message: LOGIN_MESSAGES.unverified };
    }
    throw error;
  }
}
