import { createHash, randomBytes } from "node:crypto";

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export const newToken = (): string => randomBytes(32).toString("hex");

/** What the database keeps: a copy of the database gives no working link. Null for what cannot be one of ours. */
export function hashToken(token: string): string | null {
  return TOKEN_PATTERN.test(token) ? createHash("sha256").update(token).digest("hex") : null;
}
