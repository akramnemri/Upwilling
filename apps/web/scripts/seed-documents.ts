/**
 * Synthetic official documents for local work and the tests (Task 5.7): two public ones and a private one, on the
 * association's site. Called by seed-data.ts; safe to apply again.
 */
import type { Payload } from "payload";

export const SEED_PRIVATE_DOCUMENT_TITLE = "Compte rendu interne (démonstration, privé)";

export const SEED_DOCUMENTS = [
  {
    title: "Statuts de l’association (démonstration)",
    category: "statutes",
    documentDate: "2026-01-15T12:00:00.000Z",
    isPublic: true,
    file: "statuts-demonstration.pdf",
  },
  {
    title: "Rapport d’activité 2026 (démonstration)",
    category: "activityReports",
    documentDate: "2026-12-01T12:00:00.000Z",
    isPublic: true,
    file: "rapport-activite-demonstration.pdf",
  },
  {
    title: SEED_PRIVATE_DOCUMENT_TITLE,
    category: "generalMeetings",
    documentDate: "2026-11-10T12:00:00.000Z",
    isPublic: false,
    file: "compte-rendu-interne-demonstration.pdf",
  },
] as const;

/** A valid one-page PDF showing `text` (plain ASCII), written by hand: no third-party file in the repository. */
export function syntheticPdf(text: string): Buffer {
  const content = `BT /F1 18 Tf 72 760 Td (${text.replace(/[^\w .,-]/g, " ")}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const table = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  const size = objects.length + 1;
  return Buffer.from(
    `${pdf}xref\n0 ${size}\n0000000000 65535 f \n${table}` +
      `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`,
    "latin1",
  );
}

/** The shape Payload's Local API takes for an uploaded file. */
export function pdfFile(name: string, data: Buffer = syntheticPdf("Document de demonstration")) {
  return { data, mimetype: "application/pdf", name, size: data.length };
}

/** Acts as the system, like the rest of the seed. Returns whether anything was created. */
export async function seedDocuments(payload: Payload, tenantId: number): Promise<boolean> {
  const { totalDocs } = await payload.count({
    collection: "documents",
    where: { tenant: { equals: tenantId } },
    overrideAccess: true,
  });
  if (totalDocs > 0) {
    return false;
  }
  for (const { file, ...document } of SEED_DOCUMENTS) {
    await payload.create({
      collection: "documents",
      data: { ...document, tenant: tenantId },
      file: pdfFile(file),
      overrideAccess: true,
    });
  }
  return true;
}
