import { describe, expect, it } from "vitest";

import { companyPrice, listPrice, reductionOf, type CompanyPricing } from "./amounts";

const legal = {
  confirmed: false,
  vatRegime: "exempt_training" as const,
  vatMention: "Mention de test",
  paymentTermsDays: 30,
  withdrawalDays: 14,
  firstPaymentMaxPercent: 30,
  individualsPayOnline: false,
  bank: null,
};
const fixed = { kind: "fixed", exclTaxCents: 45_050 } as const;

describe("listPrice", () => {
  it("marks the VAT wording until it is validated", () => {
    expect(listPrice(fixed, legal)).toEqual({
      listUnitPriceCents: 45_050,
      vatNote: "[Mention provisoire] Mention de test",
    });
    expect(listPrice(fixed, { ...legal, confirmed: true })?.vatNote).toBe("Mention de test");
  });

  it("sells nothing « sur devis », nor when VAT must be added", () => {
    expect(listPrice({ kind: "onQuote" }, legal)).toBeNull();
    expect(listPrice(fixed, { ...legal, vatRegime: "standard" })).toBeNull();
  });
});

describe("reductionOf", () => {
  it.each([
    [45_050, 15, 6_758], // 6757,5: half a cent goes to the customer.
    [333, 33, 110], // 109,89
    [101, 1, 1], // 1,01
    [9_999_999, 7, 700_000], // 699 999,93
  ])("%i cents, %i %%: %i cents off", (price, percent, expected) => {
    expect(reductionOf({ percent }, price)).toBe(expected);
  });

  it("never leaves less than Stripe can charge", () => {
    expect(reductionOf({ amountCents: 950 }, 1_000)).toBe(950);
    expect(reductionOf({ amountCents: 951 }, 1_000)).toBeNull();
    expect(reductionOf({ amountCents: 1_000 }, 1_000)).toBeNull();
    expect(reductionOf({ amountCents: 5_000 }, 1_000)).toBeNull();
    expect(reductionOf({ percent: 90 }, 400)).toBeNull();
    // Less than half a cent is not a reduction.
    expect(reductionOf({ percent: 1 }, 49)).toBeNull();
  });
});

describe("companyPrice", () => {
  const pricing: CompanyPricing = {
    listUnitPriceCents: 45_050,
    vatNote: "Mention de test",
    groupRates: [
      { minSeats: 10, percent: 20 },
      { minSeats: 3, percent: 10 },
    ],
    memberPercent: 15,
    isMember: false,
    code: null,
  };
  const code = { code: "RENTREE", label: "Offre de rentrée", value: { amountCents: 5_000 } };

  it("multiplies the price of one person, already rounded", () => {
    expect(companyPrice(pricing, 2)).toEqual({
      unitPriceCents: 45_050,
      totalCents: 90_100,
      reduction: null,
    });
    expect(companyPrice({ ...pricing, isMember: true }, 2)).toEqual({
      unitPriceCents: 38_292,
      totalCents: 76_584,
      reduction: { kind: "member", label: "Tarif membre Career Boost", unitCents: 6_758 },
    });
  });

  it("changes the group rate with the number of people", () => {
    const labels = [2, 3, 9, 10].map((seats) => companyPrice(pricing, seats).reduction?.label);
    expect(labels).toEqual([
      undefined,
      "Tarif groupe, dès 3 personnes",
      "Tarif groupe, dès 3 personnes",
      "Tarif groupe, dès 10 personnes",
    ]);
  });

  it("applies the best reduction alone, never two together", () => {
    const everything = { ...pricing, isMember: true, code };
    expect(companyPrice(everything, 2).reduction?.kind).toBe("member");
    expect(companyPrice(everything, 10).reduction?.kind).toBe("group");
    expect(companyPrice(everything, 10).unitPriceCents).toBe(45_050 - 9_010);
    expect(companyPrice({ ...everything, isMember: false }, 3).reduction).toEqual({
      kind: "code",
      label: "Offre de rentrée",
      unitCents: 5_000,
    });
  });

  it("keeps the code for another time when the group rate gives as much", () => {
    const same = { ...pricing, code: { ...code, value: { percent: 10 } } };
    expect(companyPrice(same, 3).reduction?.kind).toBe("group");
  });
});
