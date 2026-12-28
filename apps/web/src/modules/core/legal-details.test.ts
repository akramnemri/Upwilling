import { describe, expect, it } from "vitest";

import { checkPaymentSwitch, missingInvoiceDetails } from "./legal-details";

const LEGAL = {
  entityName: "Académie Exemple",
  legalForm: "Forme de test",
  address: "1 rue de l’Exemple",
  registration: "Immatriculation de test",
  trainingDeclaration: "Déclaration de test",
};
const WHAT = "les commandes d’entreprises";

describe("company orders and the legal details", () => {
  it("names what is missing; spaces are not a value", () => {
    expect(missingInvoiceDetails(LEGAL)).toEqual([]);
    expect(missingInvoiceDetails({ ...LEGAL, legalForm: " ", trainingDeclaration: null })).toEqual([
      "forme juridique",
      "déclaration d’activité de formation",
    ]);
    expect(missingInvoiceDetails(undefined)).toHaveLength(5);
  });

  it("refuses the switch in production only, and only when ticked", () => {
    expect(checkPaymentSwitch(WHAT, true, {}, "production")).toContain("forme juridique");
    expect(checkPaymentSwitch(WHAT, true, LEGAL, "production")).toBe(true);
    expect(checkPaymentSwitch(WHAT, false, {}, "production")).toBe(true);
    expect(checkPaymentSwitch(WHAT, true, {}, "recette")).toBe(true);
  });
});
