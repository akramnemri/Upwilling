/**
 * Recognises a Payload error by the name Payload sets on it. `instanceof` is not reliable here: in the production
 * build the Payload instance and a server action can hold different copies of Payload's error classes (Next.js
 * bundles server actions in their own layer), so `error instanceof APIError` is false for a real APIError. Payload
 * sets `name` explicitly on every error class, so it survives bundling and minification.
 */
export function isPayloadError(
  error: unknown,
  name: "APIError" | "AuthenticationError" | "LockedAuth" | "UnverifiedEmail",
): error is Error & { status?: number } {
  return error instanceof Error && error.name === name;
}
