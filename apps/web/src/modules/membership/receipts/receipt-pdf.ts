import { fileURLToPath } from "node:url";

import PDFDocument from "pdfkit";

import type { ReceiptContent } from "./receipt-content";

/**
 * Draws a receipt as a one-page A4 PDF (ADR-030). Loaded by the worker only, on first use (`import()`): pdfkit reads a
 * data file next to itself at start.
 *
 * The fonts are embedded: a PDF's built-in ones lack characters that French names and « € » need. In the worker's bundle
 * they are in `dist/fonts` (scripts/bundle-entries.mjs), at the same place relative to this code as here.
 */
const fontPath = (file: string): string =>
  fileURLToPath(new URL(`./fonts/${file}`, import.meta.url));

const MARGIN = 64;
const LABEL_WIDTH = 140;
/** No « fi » drawn as one sign: screen readers and copies would read « fscal » for « fiscal ». */
const LETTERS = { features: { liga: false } } as unknown as PDFKit.Mixins.TextOptions;

export function renderReceiptPdf(content: ReceiptContent, issuedAt: Date): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: MARGIN,
      font: fontPath("Nunito-Regular.ttf"),
      // Readable by screen readers: structure, language, title (PDF/UA).
      pdfVersion: "1.7",
      // @types/pdfkit 0.17 does not know this value, documented for pdfkit 0.21.
      subset: "PDF/UA" as never,
      tagged: true,
      lang: "fr-FR",
      displayTitle: true,
      // Dates given, so the same receipt always makes the same file.
      info: { Title: content.title, CreationDate: issuedAt, ModDate: issuedAt },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on("error", reject);

    doc.registerFont("regular", fontPath("Nunito-Regular.ttf"));
    doc.registerFont("bold", fontPath("Nunito-Bold.ttf"));
    const root = doc.struct("Document");
    doc.addStructure(root);
    /** Everything drawn belongs to a tagged element, or a screen reader would skip it. */
    const element = (type: "H1" | "P", draw: () => void) => {
      root.add(doc.struct(type, {}, draw));
    };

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
    root.end();
    doc.end();
  });
}
