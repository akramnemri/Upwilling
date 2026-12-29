import { LETTERS, makePdf, type Pdf } from "../../../lib/pdf/pdf-document";
import { dayToDate, invoiceText, type InvoiceContent, type InvoiceText } from "./invoice-content";

const MARGIN = 56;
const TEXT_SIZE = 10;
/** Left edge and width of the columns, within the margins. Amounts are aligned on the right. */
const COLUMNS = [
  { x: MARGIN, width: 250, align: "left" },
  { x: 309, width: 52, align: "right" },
  { x: 364, width: 85, align: "right" },
  { x: 454, width: 85, align: "right" },
] as const;
const RIGHT = 539;
const HEADINGS = ["Désignation", "Quantité", "Prix unitaire HT", "Montant HT"] as const;
const GAP = 7;

/** Goes to a new page when what comes next would not fit: a row is never cut in two. */
function makeRoom(doc: PDFKit.PDFDocument, height: number): void {
  if (doc.y + height > doc.page.height - MARGIN) {
    doc.addPage();
  }
}

/** Seller on the left, buyer on the right. */
function drawParties({ doc, element }: Pdf, { seller, buyer }: InvoiceText): void {
  const top = doc.y;
  const column = (lines: readonly string[], x: number, width: number): number => {
    let y = top;
    element("P", () => {
      lines.forEach((line, index) => {
        doc
          .font(index === 0 ? "bold" : "regular")
          .fontSize(TEXT_SIZE)
          .text(line, x, y, { ...LETTERS, width });
        ({ y } = doc);
      });
    });
    return y;
  };
  doc.y = Math.max(column(seller, MARGIN, 230), column(["Facturé à", ...buyer], 319, RIGHT - 319));
  doc.x = MARGIN;
}

function drawTable({ doc, root }: Pdf, { rows }: InvoiceText): void {
  const table = doc.struct("Table");
  root.add(table);
  const row = (cells: readonly string[], type: "TH" | "TD") => {
    doc.font(type === "TH" ? "bold" : "regular").fontSize(TEXT_SIZE);
    const height = Math.max(
      ...COLUMNS.map(({ width }, index) => doc.heightOfString(cells[index] ?? "", { width })),
    );
    makeRoom(doc, height + 2 * GAP);
    const top = doc.y;
    const line = doc.struct("TR");
    table.add(line);
    COLUMNS.forEach(({ x, width, align }, index) => {
      line.add(
        doc.struct(type, {}, () => {
          doc.text(cells[index] ?? "", x, top, { ...LETTERS, width, align });
        }),
      );
    });
    line.end();
    const bottom = top + height + GAP / 2;
    // A decoration: screen readers have the table itself.
    doc.markContent("Artifact");
    doc.moveTo(MARGIN, bottom).lineTo(RIGHT, bottom).lineWidth(0.5).stroke();
    doc.endMarkedContent();
    doc.y = bottom + GAP / 2;
  };
  row(HEADINGS, "TH");
  for (const cells of rows) {
    row(cells, "TD");
  }
  table.end();
  doc.x = MARGIN;
}

function draw(pdf: Pdf, text: InvoiceText): void {
  const { doc, element } = pdf;
  if (text.specimen !== null) {
    const { specimen } = text;
    element("P", () => {
      doc
        .font("bold")
        .fontSize(12)
        .text(specimen, { ...LETTERS, align: "center" });
    });
    doc.moveDown(1);
  }
  drawParties(pdf, text);
  doc.moveDown(2.5);
  element("H1", () => {
    doc.font("bold").fontSize(18).text(text.title, MARGIN, undefined, LETTERS);
  });
  doc.moveDown(0.5);
  for (const { label, value } of text.facts) {
    element("P", () => {
      doc
        .font("bold")
        .fontSize(TEXT_SIZE)
        .text(`${label} : `, { ...LETTERS, continued: true });
      doc.font("regular").text(value, LETTERS);
    });
  }
  doc.moveDown(1.5);
  drawTable(pdf, text);

  makeRoom(doc, 80);
  for (const { label, value } of text.totals) {
    element("P", () => {
      const { y } = doc;
      doc.font("bold").fontSize(TEXT_SIZE);
      doc.text(label, 319, y, { ...LETTERS, width: 130, align: "right" });
      doc.text(value, 454, y, { ...LETTERS, width: 85, align: "right" });
    });
    doc.moveDown(0.3);
  }
  doc.moveDown(1.5);
  for (const note of text.notes) {
    element("P", () => {
      doc.font("regular").fontSize(9).text(note, MARGIN, undefined, LETTERS);
    });
    doc.moveDown(0.3);
  }
}

/** Across each page, light enough to read through: a copy of any page shows it. */
function stamp(doc: PDFKit.PDFDocument, words: string): void {
  const { width, height } = doc.page;
  doc.save();
  doc.rotate(-50, { origin: [width / 2, height / 2] });
  doc
    .font("bold")
    .fontSize(52)
    .fillColor("firebrick", 0.16)
    .text(words, -width / 2, height / 2 - 36, {
      ...LETTERS,
      width: width * 2,
      align: "center",
      lineBreak: false,
    });
  doc.restore();
}

/** Draws an invoice or a credit note, from its saved content only (ADR-037). Loaded by the worker, on first use (lib/pdf). */
export function renderInvoicePdf(content: InvoiceContent): Promise<Buffer> {
  const text = invoiceText(content);
  const { specimen } = text;
  return makePdf(
    { title: text.title, date: dayToDate(content.issuedOn), margin: MARGIN },
    (pdf) => {
      draw(pdf, text);
    },
    specimen === null
      ? undefined
      : (doc) => {
          stamp(doc, specimen);
        },
  );
}
