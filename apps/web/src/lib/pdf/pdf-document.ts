import { fileURLToPath } from "node:url";

import PDFDocument from "pdfkit";

/**
 * The PDFs we issue (receipts, invoices; ADR-030): A4, our own fonts, tagged for screen readers. Loaded by the worker only,
 * on first use (`import()`): pdfkit reads a data file next to itself at start.
 *
 * The fonts are embedded: a PDF's built-in ones lack characters that French names and « € » need. In the worker's bundle
 * they are in `dist/fonts` (scripts/bundle-entries.mjs), at the same place relative to this code as here.
 */
const fontPath = (file: string): string =>
  fileURLToPath(new URL(`./fonts/${file}`, import.meta.url));

/** No « fi » drawn as one sign: screen readers and copies would read « fscal » for « fiscal ». */
export const LETTERS = { features: { liga: false } } as unknown as PDFKit.Mixins.TextOptions;

export type Pdf = {
  doc: PDFKit.PDFDocument;
  /** The document's structure. Everything drawn belongs to a tagged element, or a screen reader would skip it. */
  root: PDFKit.PDFStructureElement;
  /** Draws a title or a paragraph. */
  element: (type: "H1" | "P", draw: () => void) => void;
};

/** `date` is written in the file, so the same content always makes the same file. */
export function makePdf(
  { title, date, margin }: { title: string; date: Date; margin: number },
  draw: (pdf: Pdf) => void,
  /** Decoration added to every page once all are drawn. Screen readers skip it. */
  decoratePage?: (doc: PDFKit.PDFDocument) => void,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin,
      font: fontPath("Nunito-Regular.ttf"),
      // Readable by screen readers: structure, language, title (PDF/UA).
      pdfVersion: "1.7",
      // @types/pdfkit 0.17 does not know this value, documented for pdfkit 0.21.
      subset: "PDF/UA" as never,
      tagged: true,
      lang: "fr-FR",
      displayTitle: true,
      bufferPages: true,
      info: { Title: title, CreationDate: date, ModDate: date },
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
    draw({
      doc,
      root,
      element: (type, drawElement) => {
        root.add(doc.struct(type, {}, drawElement));
      },
    });
    root.end();
    if (decoratePage !== undefined) {
      const { start, count } = doc.bufferedPageRange();
      for (let page = start; page < start + count; page += 1) {
        doc.switchToPage(page);
        doc.markContent("Artifact");
        decoratePage(doc);
        doc.endMarkedContent();
      }
    }
    doc.end();
  });
}
