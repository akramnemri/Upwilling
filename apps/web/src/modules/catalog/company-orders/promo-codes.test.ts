import { describe, expect, it } from "vitest";

import { codeRefusal, isPromoCode, normalizePromoCode } from "./promo-codes";

const NOW = new Date("2027-01-15T10:00:00Z");
const code = {
  active: true,
  startsAt: null,
  endsAt: "2027-01-31T23:00:00Z",
  training: null,
  kind: "percent" as const,
  percent: 10,
  amountCents: null,
  maxUses: 3,
  maxUsesPerAccount: 1,
};
const order = { trainingId: 7, unitPriceCents: 45_000 };
const unused = { total: 0, byBuyer: 0 };
const refusal = (changes: object, uses = unused, now = NOW) =>
  codeRefusal({ ...code, ...changes }, order, uses, now);

describe("how a code is written", () => {
  it("ignores case and spaces", () => {
    expect(normalizePromoCode(" ren tree-27 ")).toBe("RENTREE-27");
  });

  it.each(["ABC", "RENTRÉE", "A'OR 1=1", "A".repeat(33), "", null])("refuses %s", (value) => {
    expect(isPromoCode(value)).toBe(false);
  });
});

describe("codeRefusal", () => {
  it("accepts a code from its first moment, until its last one, not included", () => {
    expect(refusal({})).toBeNull();
    expect(refusal({ startsAt: NOW.toISOString() })).toBeNull();
    expect(refusal({ startsAt: "2027-01-15T10:00:01Z" })).toBe("invalid");
    expect(refusal({ endsAt: "2027-01-15T10:00:01Z" })).toBeNull();
    expect(refusal({ endsAt: NOW.toISOString() })).toBe("invalid");
    expect(refusal({ active: false })).toBe("invalid");
  });

  it("belongs to its training, when it has one", () => {
    expect(refusal({ training: 7 })).toBeNull();
    expect(refusal({ training: 8 })).toBe("otherTraining");
  });

  it("stops at its limits", () => {
    expect(refusal({}, { total: 2, byBuyer: 0 })).toBeNull();
    expect(refusal({}, { total: 3, byBuyer: 0 })).toBe("exhausted");
    expect(refusal({}, { total: 1, byBuyer: 1 })).toBe("alreadyUsed");
  });

  it("is refused when nearly nothing would be left to pay", () => {
    expect(refusal({ kind: "amount", amountCents: 45_000 })).toBe("tooLow");
    expect(refusal({ kind: "amount", amountCents: null })).toBe("tooLow");
  });
});
