import { describe, expect, it } from "vitest";

import { isValidRevalidationSecret, revalidationSecret } from "./secret";

const PAYLOAD_SECRET = "unit-tests-only-not-a-real-secret-0000";

describe("revalidation secret", () => {
  it("is derived, never PAYLOAD_SECRET itself, and stable", () => {
    const secret = revalidationSecret(PAYLOAD_SECRET);
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(secret).not.toContain(PAYLOAD_SECRET);
    expect(revalidationSecret(PAYLOAD_SECRET)).toBe(secret);
  });

  it("differs between environments (each has its own PAYLOAD_SECRET)", () => {
    expect(revalidationSecret(`${PAYLOAD_SECRET}-other`)).not.toBe(
      revalidationSecret(PAYLOAD_SECRET),
    );
  });

  it("accepts the derived value only", () => {
    expect(isValidRevalidationSecret(revalidationSecret(PAYLOAD_SECRET), PAYLOAD_SECRET)).toBe(
      true,
    );
    expect(isValidRevalidationSecret(PAYLOAD_SECRET, PAYLOAD_SECRET)).toBe(false);
    expect(isValidRevalidationSecret("wrong", PAYLOAD_SECRET)).toBe(false);
    expect(isValidRevalidationSecret("", PAYLOAD_SECRET)).toBe(false);
    expect(isValidRevalidationSecret(null, PAYLOAD_SECRET)).toBe(false);
    expect(isValidRevalidationSecret(undefined, PAYLOAD_SECRET)).toBe(false);
  });
});
