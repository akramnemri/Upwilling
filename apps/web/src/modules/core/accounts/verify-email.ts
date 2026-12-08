import type { Payload } from "payload";

import { isPayloadError } from "./payload-errors";

// Payload's tokens: 20 random bytes in hex. Anything else cannot match, so the database is not asked.
const TOKEN_PATTERN = /^[0-9a-f]{40}$/;

/**
 * Confirms an email address with the token from the verification email (Task 3.4b). True when the account is
 * now verified; false for an unknown, already used or malformed token. Payload removes the token once used.
 */
export async function verifyEmail(payload: Payload, token: string): Promise<boolean> {
  if (!TOKEN_PATTERN.test(token)) {
    return false;
  }
  try {
    return await payload.verifyEmail({ collection: "users", token });
  } catch (error) {
    // Payload answers an unknown token with 403 ("Verification token is invalid").
    if (isPayloadError(error, "APIError") && error.status === 403) {
      return false;
    }
    throw error;
  }
}
