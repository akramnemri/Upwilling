import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";

import {
  dayToDate,
  formatAmount,
  invoiceNumber,
  invoiceText,
  parisDay,
  SPECIMEN,
  totalOf,
  type InvoiceContent,
} from "./invoice-content";
import { renderInvoicePdf } from "./invoice-pdf";

// Invented academy and company; 123456782 only passes the checksum.
const invoice = (changes: Partial<InvoiceContent> = {}): InvoiceContent => ({
  kind: "invoice",
  number: "SPECIMEN-000001",
  issuedOn: "2026-12-29",
  specimen: true,
  corrects: null,
  seller: [
    "Académie Exemple",
    "SAS au capital de 1 000 €",
    "1 rue de l’Exemple, 00000 Exempleville",
  ],
  buyer: {
    name: "Société Œuvré & Żółć",
    address: "2 rue de l’Exemple\n00000 Exempleville",
    siren: "123456782",
  },
  lines: [
    {
      label: "Formation « Linux embarqué », le lundi 1er mars 2027",
      quantity: 3,
      unitPriceCents: 45_000,
    },
    { label: "Réduction : Tarif groupe, par personne", quantity: 3, unitPriceCents: -4_567 },
  ],
  vatMention: "Exonération de TVA, mention de test",
  settlement: { status: "paid", paidOn: "2026-12-28", means: "par carte bancaire" },
  orderReference: "session-exemple",
  ...changes,
});
const creditNote = (): InvoiceContent =>
  invoice({
    kind: "credit_note",
    number: "SPECIMEN-000002",
    corrects: { number: "SPECIMEN-000001", issuedOn: "2026-12-29", reason: "session annulée" },
  });

/** Each page's text, as a PDF reader gives it to a screen reader or a copy. */
async function readBack(pdf: Buffer) {
  const document = await getDocument({ data: new Uint8Array(pdf) }).promise;
  const pages: string[] = [];
  for (let index = 1; index <= document.numPages; index += 1) {
    const { items } = await (await document.getPage(index)).getTextContent();
    pages.push(
      items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/gu, " "),
    );
  }
  const { info } = await document.getMetadata();
  return { pages, title: (info as { Title?: string }).Title };
}

describe("the invoice's content", () => {
  it("adds up in whole cents, reductions included", () => {
    expect(totalOf(invoice().lines)).toBe(3 * (45_000 - 4_567));
    expect(totalOf([])).toBe(0);
  });

  it("always shows the cents", () => {
    expect(formatAmount(135_000).replace(/\s/gu, " ")).toBe("1 350,00 €");
    expect(formatAmount(5).replace(/\s/gu, " ")).toBe("0,05 €");
  });

  it("says what is left to pay: nothing once paid, everything with a due date", () => {
    const left = (content: InvoiceContent) =>
      invoiceText(content).totals.at(-1)?.value.replace(/\s/gu, " ");
    expect(left(invoice())).toBe("0,00 €");
    const due = invoice({ settlement: { status: "due", dueOn: "2027-01-28" } });
    expect(left(due)).toBe("1 212,99 €");
    expect(invoiceText(due).facts).toContainEqual({
      label: "À payer au plus tard le",
      value: "28 janvier 2027",
    });
  });

  it("says where to send a transfer, only while it is due (Task 7.3)", () => {
    const bank = { holder: "Académie Exemple", iban: `FR76${"0".repeat(23)}`, bic: "TESTFRPP" };
    const labels = (content: InvoiceContent) =>
      invoiceText(content).facts.map(({ label }) => label);
    const due = invoice({ settlement: { status: "due", dueOn: "2027-01-28" }, bank });
    expect(invoiceText(due).facts).toContainEqual({
      label: "Référence à indiquer",
      value: "SPECIMEN-000001",
    });
    expect(labels(due)).toContain("IBAN");
    expect(labels(invoice({ bank }))).not.toContain("IBAN");
    const cancelled = invoiceText({
      ...creditNote(),
      settlement: due.settlement,
      bank,
      corrects: {
        number: "SPECIMEN-000001",
        issuedOn: "2026-12-29",
        reason: "commande annulée avant son paiement",
        unpaid: true,
      },
    });
    expect(cancelled.facts.map(({ label }) => label)).not.toContain("IBAN");
    expect(cancelled.totals.at(-1)?.value.replace(/\s/gu, " ")).toBe("0,00 €");
  });

  it("keeps specimens and real documents in two series", () => {
    expect(invoiceNumber(1, true)).toBe("SPECIMEN-000001");
    expect(invoiceNumber(1, false)).toBe("UW-000001");
    expect(invoiceNumber(1_234_567, false)).toBe("UW-1234567");
  });

  it("is dated in France, whatever the server's time zone", () => {
    expect(parisDay(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
    expect(parisDay(new Date("2027-06-30T21:59:00Z"))).toBe("2027-06-30");
    expect(parisDay(dayToDate("2027-03-28"))).toBe("2027-03-28");
  });
});

// The first drawing loads the fonts: slow on a busy computer.
describe("the PDF", { timeout: 30_000 }, () => {
  it("of an invoice reads back whole", async () => {
    const { pages, title } = await readBack(await renderInvoicePdf(invoice()));
    expect(title).toBe("Facture n° SPECIMEN-000001");
    expect(pages).toHaveLength(1);
    for (const part of [
      "Académie Exemple",
      "Société Œuvré & Żółć",
      "SIREN 123456782",
      "Facture n° SPECIMEN-000001",
      "Émis le : 29 décembre 2026",
      "Reçu le 28 décembre 2026, par carte bancaire",
      "Formation « Linux embarqué », le lundi 1er mars 2027",
      "450,00 €",
      "1 350,00 €",
      "-45,67 €",
      "-137,01 €",
      "1 212,99 €",
      "Exonération de TVA, mention de test.",
      "indemnité forfaitaire de 40 €",
      "session-exemple",
    ]) {
      expect(pages[0]).toContain(part);
    }
  });

  it("of a credit note names the invoice it cancels, and asks for nothing", async () => {
    const { pages, title } = await readBack(await renderInvoicePdf(creditNote()));
    expect(title).toBe("Avoir n° SPECIMEN-000002");
    expect(pages[0]).toContain("la facture n° SPECIMEN-000001 du 29 décembre 2026, en totalité");
    expect(pages[0]).toContain("session annulée");
    expect(pages[0]).toMatch(/À vous rembourser 1 212,99 €/);
    expect(pages[0]).not.toMatch(/Reste à payer|pénalités/);
  });

  it("says « SPÉCIMEN » on every page, and never on a real one", async () => {
    const lines = Array.from({ length: 24 }, (_, index) => ({
      label: `Ligne ${String(index)}. ${"Texte assez long. ".repeat(8)}`,
      quantity: 1,
      unitPriceCents: 100,
    }));
    const specimen = await readBack(await renderInvoicePdf(invoice({ lines })));
    expect(specimen.pages.length).toBeGreaterThan(1);
    for (const page of specimen.pages) {
      expect(page).toContain(SPECIMEN);
    }
    // No row was lost between two pages.
    const everything = specimen.pages.join(" ");
    for (let index = 0; index < 24; index += 1) {
      expect(everything).toContain(`Ligne ${String(index)}.`);
    }
    const real = await readBack(
      await renderInvoicePdf(invoice({ lines, specimen: false, number: "UW-000001" })),
    );
    expect(real.pages.join(" ")).not.toMatch(/SP[ÉE]CIMEN/);
  });

  it("is the same file every time", async () => {
    expect((await renderInvoicePdf(invoice())).equals(await renderInvoicePdf(invoice()))).toBe(
      true,
    );
  });
});
