import type { Payload, TypedUser } from "payload";

/** Never tells « not yours » from « does not exist ». */
const notFound = () =>
  new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });

const ID = /^[1-9]\d{0,9}$/;

/**
 * The PDF of a receipt, for its member, the association's managers and super admins (ADR-030). The collection's own access
 * rule decides, at every download. Nothing keeps a copy: no browser or CDN cache.
 */
export async function serveReceipt(
  payload: Payload,
  rawId: string,
  user: TypedUser | null,
): Promise<Response> {
  const id = Number(rawId);
  if (user === null || !ID.test(rawId) || id > 2_147_483_647) {
    return notFound();
  }
  const allowed = await payload.find({
    collection: "receipts",
    where: { id: { equals: id } },
    select: { number: true },
    depth: 0,
    limit: 1,
    user,
    overrideAccess: false,
  });
  const receipt = allowed.docs[0];
  if (receipt === undefined) {
    return notFound();
  }
  const { pdf } = await payload.findByID({
    collection: "receipts",
    id: receipt.id,
    select: { pdf: true },
    depth: 0,
    // Read just above with the user's own rights. This field is hidden from every answer of the API.
    overrideAccess: true,
    showHiddenFields: true,
  });
  const file = Buffer.from(pdf, "base64");
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(file.length),
      "Content-Disposition": `inline; filename="${receiptFilename(receipt.number)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, noarchive",
    },
  });
}

export const receiptFilename = (number: string): string => `recu-${number}.pdf`;
