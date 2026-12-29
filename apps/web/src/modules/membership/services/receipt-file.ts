import type { Payload, TypedUser } from "payload";

import { privateFileNotFound, readRecordId, sendStoredPdf } from "../../../lib/http/private-file";

/**
 * The PDF of a receipt, for its member, the association's managers and super admins (ADR-030). The collection's own access
 * rule decides, at every download.
 */
export async function serveReceipt(
  payload: Payload,
  rawId: string,
  user: TypedUser | null,
): Promise<Response> {
  const id = readRecordId(rawId);
  if (user === null || id === null) {
    return privateFileNotFound();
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
    return privateFileNotFound();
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
  return sendStoredPdf(pdf, receiptFilename(receipt.number));
}

export const receiptFilename = (number: string): string => `recu-${number}.pdf`;
