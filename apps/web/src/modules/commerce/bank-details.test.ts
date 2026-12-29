import { describe, expect, it } from "vitest";

import { formatIban, isBic, isIban, toBankDetails } from "./bank-details";

// Not an account: twenty-three zeros, with the two digits that make the check pass.
const FAKE_IBAN = `FR76${"0".repeat(23)}`;

describe("the academy's bank details (Task 7.3)", () => {
  it.each([
    ["as banks write it", FAKE_IBAN, true],
    ["with spaces and small letters", FAKE_IBAN.toLowerCase().replace(/(.{4})/g, "$1 "), true],
    ["one digit wrong", `${FAKE_IBAN.slice(0, -1)}1`, false],
    ["two digits swapped", `FR67${"0".repeat(23)}`, false],
    ["French but too short", `FR76${"0".repeat(20)}`, false],
    ["not an IBAN", "bonjour", false],
    ["empty", "", false],
  ])("an IBAN %s", (_name, iban, expected) => {
    expect(isIban(iban)).toBe(expected);
  });

  it("a BIC has 8 or 11 characters", () => {
    expect(["TESTFRPP", "testfrppxxx", "TESTFRP", "TESTFRPPXX", "1ESTFRPP"].map(isBic)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it("is complete, or not there at all", () => {
    const stored = { bankHolder: " Académie Exemple ", iban: `${FAKE_IBAN} `, bic: "testfrpp" };
    expect(toBankDetails(stored)).toEqual({
      holder: "Académie Exemple",
      iban: FAKE_IBAN,
      bic: "TESTFRPP",
    });
    for (const field of ["bankHolder", "iban", "bic"] as const) {
      expect(toBankDetails({ ...stored, [field]: null })).toBeNull();
      expect(toBankDetails({ ...stored, [field]: " " })).toBeNull();
    }
    expect(toBankDetails({})).toBeNull();
  });

  it("prints an IBAN by groups of four, and leaves a placeholder alone", () => {
    expect(formatIban(FAKE_IBAN)).toBe("FR76 0000 0000 0000 0000 0000 000");
    expect(formatIban("[À compléter : IBAN]")).toBe("[À compléter : IBAN]");
  });
});
