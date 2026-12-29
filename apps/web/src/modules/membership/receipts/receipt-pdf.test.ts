import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";

import {
  membershipSubject,
  receiptContent,
  receiptNumber,
  receiptYear,
  type ReceiptFacts,
} from "./receipt-content";
import { renderReceiptPdf } from "./receipt-pdf";

const issuedAt = new Date("2026-12-28T10:00:00Z");
const subject = (planName: string) =>
  membershipSubject({
    planName,
    durationMonths: 12,
    startsAt: issuedAt,
    endsAt: new Date("2027-12-27T23:00:00Z"),
  });
const facts = (overrides: Partial<ReceiptFacts> = {}): ReceiptFacts => ({
  number: "CB-2026-0001",
  issuedAt,
  issuer: ["Association Exemple", "[À compléter : adresse du siège]"],
  payerName: "Éléonore Œuvré-Żółć",
  subject: subject("Étudiant"),
  amountCents: 3_050,
  paidAt: issuedAt,
  orderReference: "adhesion-exemple",
  ...overrides,
});

const render = (overrides?: Partial<ReceiptFacts>) =>
  renderReceiptPdf(receiptContent(facts(overrides)), issuedAt);

/** The text as a PDF reader gives it to a screen reader or a copy. */
async function readBack(pdf: Buffer) {
  const document = await getDocument({ data: new Uint8Array(pdf) }).promise;
  const page = await document.getPage(1);
  const { items } = await page.getTextContent();
  const text = items.map((item) => ("str" in item ? item.str : "")).join(" ");
  const { info } = await document.getMetadata();
  return {
    pages: document.numPages,
    // Narrow and no-break spaces, as French typography and Intl write them.
    text: text.replace(/\s+/gu, " "),
    title: (info as { Title?: string }).Title,
  };
}

describe("the receipt's PDF", () => {
  it("reads back with accents, ligatures and the euro sign", async () => {
    const { pages, text, title } = await readBack(await render());
    expect(pages).toBe(1);
    expect(title).toBe("Reçu de paiement n° CB-2026-0001");
    for (const part of [
      "Association Exemple",
      "[À compléter : adresse du siège]",
      "Reçu de paiement n° CB-2026-0001",
      "Éléonore Œuvré-Żółć",
      "Adhésion « Étudiant », 12 mois",
      "Du 28 décembre 2026 au 27 décembre 2027 inclus",
      "30,50 €",
      "adhesion-exemple",
      "Ce n’est pas un reçu fiscal.",
    ]) {
      expect(text).toContain(part);
    }
  });

  it("prints the thousands with a space that the font has", async () => {
    const { text } = await readBack(await render({ amountCents: 123_456_700 }));
    // A sign that the font lacks, printed as an empty box, reads back as a null character.
    expect(text).toContain("1 234 567 €");
  });

  it("is the same file every time", async () => {
    expect((await render()).equals(await render())).toBe(true);
  });

  it("stays on one page with the longest names allowed", async () => {
    const { pages } = await readBack(
      await render({ payerName: "Prénom ".repeat(28), subject: subject("Formule ".repeat(10)) }),
    );
    expect(pages).toBe(1);
  });

  it("does not fail on characters the font lacks", async () => {
    expect((await render({ payerName: "名前 🙂" })).subarray(0, 5).toString()).toBe("%PDF-");
  });
});

describe("the receipt's number", () => {
  it("follows the year in Paris, not in UTC", () => {
    expect(receiptYear(new Date("2026-12-31T22:59:59Z"))).toBe(2026);
    expect(receiptYear(new Date("2026-12-31T23:00:00Z"))).toBe(2027);
  });

  it("has four digits, more when needed", () => {
    expect(receiptNumber(2026, 1)).toBe("CB-2026-0001");
    expect(receiptNumber(2026, 12_345)).toBe("CB-2026-12345");
  });
});
