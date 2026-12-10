import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Header carrying the shared secret on calls to a web container's internal endpoint. */
export const REVALIDATE_SECRET_HEADER = "x-upwilling-revalidate-secret";

// Changing this label changes the secret everywhere at once (every container derives it the same way).
const DERIVATION_LABEL = "upwilling:internal-revalidate:v1";

/**
 * The secret the worker sends and the web containers expect (Task 3.5b, plan D2): derived from PAYLOAD_SECRET,
 * which every container of a stack already holds, so no extra variable has to be provisioned. A derived value,
 * never PAYLOAD_SECRET itself, travels in the header: a leak of the header does not reveal the key that signs
 * sessions.
 */
export function revalidationSecret(payloadSecret: string): string {
  return createHmac("sha256", payloadSecret).update(DERIVATION_LABEL).digest("hex");
}

/** Constant-time check of a received header value; false when the header is missing. */
export function isValidRevalidationSecret(
  received: string | null | undefined,
  payloadSecret: string,
): boolean {
  if (received === null || received === undefined || received === "") {
    return false;
  }
  // Hashing both sides gives equal lengths, which timingSafeEqual requires, without revealing the length.
  const expected = createHash("sha256").update(revalidationSecret(payloadSecret)).digest();
  const actual = createHash("sha256").update(received).digest();
  return timingSafeEqual(expected, actual);
}
