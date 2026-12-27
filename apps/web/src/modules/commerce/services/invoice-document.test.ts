import { describe, expect, it } from "vitest";

import { sampleOrder } from "../../../../tests/factories/order";
import { addDays, buildInvoiceDocument } from "./invoice-document";
import { formatCents, renderInvoicePdf } from "./invoice-pdf";
import { SELLERS } from "./sellers";

const numbering = { number: "F-000001", issuedOn: "2027-01-15" };

describe("buildInvoiceDocument", () => {
  it("carries the mentions of a business invoice with a purchase order", () => {
    const invoice = buildInvoiceDocument(sampleOrder(), SELLERS.upwilling, numbering);
    expect(invoice).toMatchObject({
      number: "F-000001",
      issuedOn: "2027-01-15",
      dueOn: "2027-03-01",
      purchaseOrderNumber: "BC-2027-042",
      subtotalCents: 270_000,
      vatCents: 0,
      totalCents: 270_000,
      buyer: { siren: "000000003" },
    });
    const text = invoice.mentions.join("\n");
    for (const expected of [
      "prestation de services",
      "Exonération de TVA",
      "Escompte",
      "Pénalités de retard",
      "40 €",
      "ne vaut pas agrément",
    ]) {
      expect(text).toContain(expected);
    }
  });

  it("leaves business-only terms out of an individual's invoice", () => {
    const invoice = buildInvoiceDocument(
      { ...sampleOrder(), customerSiren: null },
      SELLERS.upwilling,
      numbering,
    );
    expect(invoice.mentions.join("\n")).not.toContain("40 €");
  });

  it("is due at once when already paid", () => {
    const invoice = buildInvoiceDocument(
      { ...sampleOrder(), status: "paid" },
      SELLERS.upwilling,
      numbering,
    );
    expect(invoice).toMatchObject({ paid: true, dueOn: "2027-01-15" });
  });
});

describe("addDays", () => {
  it("crosses months, leap days and the change to summer time", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
    expect(addDays("2026-12-15", 30)).toBe("2027-01-14");
  });
});

describe("invoice PDF", () => {
  it("formats cents without floats", () => {
    expect(formatCents(5)).toBe("0,05\u00a0€");
    expect(formatCents(123_456_789)).toBe("1\u00a0234\u00a0567,89\u00a0€");
  });

  it("renders a PDF file", async () => {
    const invoice = buildInvoiceDocument(sampleOrder(), SELLERS.upwilling, numbering);
    const pdf = await renderInvoicePdf(invoice);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
