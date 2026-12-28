import { membershipSubject, receiptContent } from "../modules/membership/receipts/receipt-content";
import { renderReceiptPdf } from "../modules/membership/receipts/receipt-pdf";

/**
 * Draws one invented receipt from the bundled code, fonts and data files, with no database (ADR-030). CI runs it inside
 * the image on both architectures (infra/ci/build-and-check-image.sh): a file missing from the image fails there, not
 * when the first member pays. Writes the PDF to standard output.
 */
const day = new Date("2026-12-28T10:00:00Z");
const pdf = await renderReceiptPdf(
  receiptContent({
    number: "CB-2026-0001",
    issuedAt: day,
    issuer: ["Association Exemple", "[À compléter : adresse du siège]"],
    payerName: "Éléonore Œuvré-Żółć",
    subject: membershipSubject({
      planName: "Étudiant",
      durationMonths: 12,
      startsAt: day,
      endsAt: new Date("2027-12-27T23:00:00Z"),
    }),
    amountCents: 3_000,
    paidAt: day,
    orderReference: "adhesion-exemple",
  }),
  day,
);
process.stdout.write(pdf);
