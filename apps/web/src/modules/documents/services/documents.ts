import { getPayloadClient } from "../../../lib/payload-client";
import { findTenantId } from "../../core/server";
import { DOCUMENTS_SITE, type DocumentCategory } from "../definitions";

/**
 * Public documents, read as a visitor (no user, access checked), whoever is logged in: a private document does not
 * exist here. NOT cached, unlike pages and news: a document made private must leave the site at once, even when the
 * worker that refreshes the caches is stopped (ADR-029). One small query per view.
 */

export type PublicDocument = {
  readonly id: number;
  readonly title: string;
  readonly category: DocumentCategory;
  /** ISO date. */
  readonly documentDate: string;
  readonly bytes: number;
};

/** The newest first. */
export async function listPublicDocuments(): Promise<PublicDocument[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(DOCUMENTS_SITE)]);
  const { docs } = await payload.find({
    collection: "documents",
    where: { tenant: { equals: tenantId } },
    select: { title: true, category: true, documentDate: true, filesize: true },
    // Two documents may share a date: the id keeps their order.
    sort: ["-documentDate", "-id"],
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return docs.map(({ id, title, category, documentDate, filesize }) => ({
    id,
    title,
    category,
    documentDate,
    bytes: filesize ?? 0,
  }));
}

/** The stored file name of a public document, or null when a visitor may not read it. */
export async function findPublicDocumentFile(id: number): Promise<string | null> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(DOCUMENTS_SITE)]);
  const { docs } = await payload.find({
    collection: "documents",
    where: { and: [{ id: { equals: id } }, { tenant: { equals: tenantId } }] },
    select: { filename: true },
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  return docs[0]?.filename ?? null;
}
