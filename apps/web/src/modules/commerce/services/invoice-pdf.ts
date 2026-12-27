import PDFDocument from "pdfkit";

import type { InvoiceDocument } from "./invoice-document";

const MARGIN = 50;
const RIGHT = 545;
const WIDTH = RIGHT - MARGIN;

/** 123456 -> "1 234,56 €". No float is involved. The PDF's built-in font has no narrow space: use a plain one. */
export function formatCents(cents: number): string {
  const euros = String(Math.trunc(cents / 100)).replace(/\B(?=(\d{3})+$)/g, "\u00a0");
  return `${euros},${String(cents % 100).padStart(2, "0")}\u00a0€`;
}

const formatDate = (date: string) => date.split("-").reverse().join("/");

/** Draws an issued invoice from its frozen content only, so the same invoice can be drawn again at any time. */
export async function renderInvoicePdf(invoice: InvoiceDocument): Promise<Buffer> {
  const pdf = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    lang: "fr-FR",
    info: { Title: `Facture ${invoice.number}`, Author: invoice.seller.name },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
  });
  const { seller, buyer, line } = invoice;

  pdf.font("Helvetica-Bold").fontSize(20).text(`Facture ${invoice.number}`);
  pdf.font("Helvetica").fontSize(10).moveDown(0.5);
  pdf.text(`Date d'émission : ${formatDate(invoice.issuedOn)}`);
  pdf.text(`Date d'échéance : ${formatDate(invoice.dueOn)}`);
  if (invoice.purchaseOrderNumber !== null) {
    pdf.text(`Bon de commande : ${invoice.purchaseOrderNumber}`);
  }

  const partiesTop = pdf.y + 20;
  const party = (title: string, x: number, lines: (string | null)[]) => {
    pdf.font("Helvetica-Bold").text(title, x, partiesTop, { width: 235 });
    pdf.font("Helvetica").text(lines.filter((text) => text !== null).join("\n"), { width: 235 });
    return pdf.y;
  };
  const sellerBottom = party("Vendeur", MARGIN, [
    seller.name,
    seller.legalForm,
    seller.address,
    `SIREN : ${seller.siren}`,
    seller.registration,
    `N° de TVA : ${seller.vatNumber}`,
  ]);
  const buyerBottom = party("Client", 310, [
    buyer.name,
    buyer.address,
    buyer.siren === null ? null : `SIREN : ${buyer.siren}`,
    buyer.vatNumber === null ? null : `N° de TVA : ${buyer.vatNumber}`,
  ]);

  let y = Math.max(sellerBottom, buyerBottom) + 25;
  const row = (cells: [string, string, string, string, string], bold = false) => {
    pdf.font(bold ? "Helvetica-Bold" : "Helvetica");
    const [label, quantity, unit, vat, total] = cells;
    pdf.text(quantity, 295, y, { width: 40, align: "right" });
    pdf.text(unit, 340, y, { width: 80, align: "right" });
    pdf.text(vat, 425, y, { width: 40, align: "right" });
    pdf.text(total, 470, y, { width: 75, align: "right" });
    pdf.text(label, MARGIN, y, { width: 240 });
    y = pdf.y + 6;
    pdf.moveTo(MARGIN, y).lineTo(RIGHT, y).lineWidth(0.5).stroke();
    y += 8;
  };
  row(["Désignation", "Qté", "Prix unit. HT", "TVA", "Total HT"], true);
  row([
    `${line.label}\nParticipants : ${line.participants.join(", ")}`,
    String(line.quantity),
    formatCents(line.unitPriceCents),
    "0 %",
    formatCents(invoice.subtotalCents),
  ]);

  const total = (label: string, cents: number, bold = false) => {
    pdf.font(bold ? "Helvetica-Bold" : "Helvetica");
    pdf.text(label, 340, y, { width: 120 });
    pdf.text(formatCents(cents), 460, y, { width: 85, align: "right" });
    y = pdf.y + 4;
  };
  total("Total HT", invoice.subtotalCents);
  total("TVA", invoice.vatCents);
  total("Total TTC", invoice.totalCents, true);

  pdf
    .font("Helvetica")
    .text(
      invoice.paid
        ? "Facture acquittée."
        : `À régler par virement au plus tard le ${formatDate(invoice.dueOn)}, avec la référence ${invoice.number}.\nIBAN : ${seller.iban}`,
      MARGIN,
      y + 20,
      { width: WIDTH },
    );
  pdf.moveDown(1.5).fontSize(8);
  for (const mention of invoice.mentions) {
    pdf.text(mention, { width: WIDTH }).moveDown(0.3);
  }
  pdf.end();
  return done;
}
