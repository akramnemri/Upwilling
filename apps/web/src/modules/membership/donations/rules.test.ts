import { describe, expect, it } from "vitest";

import { canMoveDonation, DONATION_STATUSES, type DonationValues } from "./rules";
import { parseDonation } from "./validation";

const values = (overrides: Partial<DonationValues> = {}): DonationValues => ({
  amount: "20",
  otherAmount: "",
  name: "Prénom Exemple",
  email: "donateur@example.test",
  ...overrides,
});
const cents = (amount: string, otherAmount = "") => {
  const result = parseDonation(values({ amount, otherAmount }));
  return result.ok ? result.data.amountCents : Object.keys(result.errors);
};

describe("the amount of a donation", () => {
  it.each([
    ["10", "", 1_000],
    ["100", "", 10_000],
    ["other", "5", 500],
    ["other", " 1000 ", 100_000],
    // Typed without choosing « Autre montant »: there is no doubt.
    ["", "37", 3_700],
  ])("choice %j and free amount %j give %i cents", (amount, free, expected) => {
    expect(cents(amount, free)).toBe(expected);
  });

  it.each([
    "4",
    "1001",
    "0",
    "-20",
    "+20",
    "12,5",
    "12.50",
    "20.0",
    "1e3",
    "0x20",
    "1 000",
    "1\u00a0000",
    "020",
    "２０",
    "20 €",
    "Infinity",
    "NaN",
    "99999999999999999999",
    "",
  ])("refuses the free amount %j", (free) => {
    expect(cents("other", free)).toEqual(["otherAmount"]);
  });

  it.each(["", "15", "10.0", "1000", "__proto__"])("refuses the choice %j", (amount) => {
    expect(cents(amount)).toEqual(["amount"]);
  });

  it("does not guess between a suggested amount and a free one", () => {
    expect(cents("20", "300")).toEqual(["amount"]);
  });
});

describe("the donor", () => {
  it("is cleaned: one line, lower-case address", () => {
    expect(
      parseDonation(values({ name: " Prénom\r\nExemple\0 ", email: " Donateur@Example.TEST " })),
    ).toEqual({
      ok: true,
      data: { amountCents: 2_000, name: "Prénom Exemple", email: "donateur@example.test" },
    });
  });

  it("gives every field to correct at once", () => {
    const result = parseDonation({ amount: "", otherAmount: "", name: " ", email: "x" });
    expect(result.ok ? [] : Object.keys(result.errors).sort()).toEqual(["amount", "email", "name"]);
  });

  it("refuses a name or an address that is too long", () => {
    expect(parseDonation(values({ name: "a".repeat(101) })).ok).toBe(false);
    expect(parseDonation(values({ email: `${"a".repeat(250)}@example.test` })).ok).toBe(false);
  });
});

describe("states", () => {
  it("lets a late payment revive an abandoned donation, and nothing leave « received »", () => {
    expect(canMoveDonation("cancelled", "received")).toBe(true);
    expect(DONATION_STATUSES.filter((to) => canMoveDonation("received", to))).toEqual([]);
  });
});
