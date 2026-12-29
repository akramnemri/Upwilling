import { describe, expect, it } from "vitest";

import { companyInvoiceEmail, type InvoiceEmailFacts } from "./company-invoice-email";

const facts: InvoiceEmailFacts = {
  siteName: "UpWilling",
  kind: "invoice",
  number: "SPECIMEN-000001",
  specimen: true,
  orderReference: "session-test",
  paid: true,
  transfer: null,
  url: "http://upwilling.localhost:3000/compte/commandes/1",
};
const textOf = (changes: Partial<InvoiceEmailFacts>): string =>
  JSON.stringify(companyInvoiceEmail({ ...facts, ...changes }));

describe("companyInvoiceEmail (Tasks 7.4 and 7.3)", () => {
  it("asks for money only when some is due", () => {
    expect(textOf({})).toContain("déjà payée");
    const due = textOf({
      paid: false,
      transfer: { dueOn: "2027-02-03", heldUntil: "2027-02-10" },
    });
    expect(due).toContain("Votre facture à payer");
    expect(due).toContain("au plus tard le 3 février 2027");
    expect(due).toContain("gardées jusqu’au 10 février 2027");
    expect(due).not.toContain("déjà payée");
    // No longer awaited by the time it leaves.
    expect(textOf({ paid: false })).not.toContain("au plus tard");
  });

  it("promises a refund only when money was received", () => {
    expect(textOf({ kind: "credit_note" })).toContain("doit vous rembourser");
    const unpaid = textOf({ kind: "credit_note", paid: false });
    expect(unpaid).not.toContain("rembourser");
    expect(unpaid).toContain("rien à payer");
    expect(unpaid).toContain("virement est déjà parti");
  });
});
