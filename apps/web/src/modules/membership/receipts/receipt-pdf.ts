import { LETTERS, makePdf } from "../../../lib/pdf/pdf-document";
import type { ReceiptContent } from "./receipt-content";

const MARGIN = 64;
const LABEL_WIDTH = 140;

/** Draws a receipt as a one-page A4 PDF (ADR-030). Loaded by the worker only, on first use (lib/pdf). */
export function renderReceiptPdf(content: ReceiptContent, issuedAt: Date): Promise<Buffer> {
  return makePdf({ title: content.title, date: issuedAt, margin: MARGIN }, ({ doc, element }) => {
    element("P", () => {
      content.issuer.forEach((line, index) => {
        doc
          .font(index === 0 ? "bold" : "regular")
          .fontSize(11)
          .text(line, LETTERS);
      });
    });
    doc.moveDown(3);
    element("H1", () => {
      doc.font("bold").fontSize(20).text(content.title, LETTERS);
    });
    doc.moveDown(1.5);
    const valueWidth = doc.page.width - 2 * MARGIN - LABEL_WIDTH;
    for (const { label, value } of content.rows) {
      element("P", () => {
        const { y } = doc;
        doc
          .font("bold")
          .fontSize(11)
          .text(label, MARGIN, y, { ...LETTERS, width: LABEL_WIDTH });
        doc.font("regular").text(value, MARGIN + LABEL_WIDTH, y, { ...LETTERS, width: valueWidth });
      });
      doc.moveDown(0.6);
    }
    doc.moveDown(2);
    for (const note of content.notes) {
      element("P", () => {
        doc.font("regular").fontSize(11).text(note, MARGIN, undefined, LETTERS);
      });
    }
  });
}
