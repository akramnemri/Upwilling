import { APIError, AuthenticationError, UnverifiedEmail } from "payload";
import { describe, expect, it } from "vitest";

import { isPayloadError } from "./payload-errors";

describe("isPayloadError", () => {
  it("recognises Payload's errors by name, including subclasses", () => {
    expect(isPayloadError(new AuthenticationError(), "AuthenticationError")).toBe(true);
    expect(isPayloadError(new UnverifiedEmail({ t: undefined as never }), "UnverifiedEmail")).toBe(
      true,
    );
    expect(isPayloadError(new APIError("Verification token is invalid.", 403), "APIError")).toBe(
      true,
    );
    expect(isPayloadError(new AuthenticationError(), "APIError")).toBe(false);
  });

  it("recognises an error from another copy of Payload's classes", () => {
    // What a server action sees in the production build: same name, different class.
    class CopiedAPIError extends Error {
      status = 403;
      constructor(message: string) {
        super(message);
        this.name = "APIError";
      }
    }
    expect(new CopiedAPIError("x") instanceof APIError).toBe(false);
    expect(isPayloadError(new CopiedAPIError("x"), "APIError")).toBe(true);
  });

  it("refuses anything else", () => {
    expect(isPayloadError(new Error("boom"), "APIError")).toBe(false);
    expect(isPayloadError({ name: "APIError" }, "APIError")).toBe(false);
    expect(isPayloadError(undefined, "LockedAuth")).toBe(false);
  });
});
