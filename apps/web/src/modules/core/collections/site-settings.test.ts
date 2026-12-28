import { describe, expect, it } from "vitest";

import { isAppointmentUrl } from "./site-settings";

describe("appointment link (AC-17)", () => {
  it("is optional, and otherwise a complete https address", () => {
    for (const value of [null, undefined, "", "https://example.com/rendez-vous"]) {
      expect(isAppointmentUrl(value)).toBe(true);
    }
    for (const value of [
      "javascript:alert(1)",
      "http://example.com/rendez-vous",
      "example.com/rendez-vous",
      "/contact",
      42,
    ]) {
      expect(isAppointmentUrl(value)).toContain("https://");
    }
  });
});
