import { describe, expect, it } from "vitest";

import { companyPrice } from "./amounts";

const legal = {
  confirmed: false,
  vatRegime: "exempt_training" as const,
  vatMention: "Mention de test",
  paymentTermsDays: 30,
  withdrawalDays: 14,
  firstPaymentMaxPercent: 30,
  individualsPayOnline: false,
};
const fixed = { kind: "fixed", exclTaxCents: 45_050 } as const;

describe("companyPrice", () => {
  it("multiplies whole cents, and marks the VAT wording until it is validated", () => {
    expect(companyPrice(fixed, 3, legal)).toEqual({
      unitPriceCents: 45_050,
      totalCents: 135_150,
      vatNote: "[Mention provisoire] Mention de test",
    });
    expect(companyPrice(fixed, 3, { ...legal, confirmed: true })?.vatNote).toBe("Mention de test");
  });

  it("sells nothing « sur devis », nor when VAT must be added", () => {
    expect(companyPrice({ kind: "onQuote" }, 1, legal)).toBeNull();
    expect(companyPrice(fixed, 1, { ...legal, vatRegime: "standard" })).toBeNull();
  });
});
