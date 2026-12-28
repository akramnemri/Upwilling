import { notFound } from "next/navigation";

import type { TenantSlug } from "../../core";
import { requireSite } from "../../core/server";
import { DOCUMENTS_SITE } from "../definitions";

/** The association, when its host received the request; every other host answers 404 (Host header only). */
export async function requireDocumentsSite(): Promise<TenantSlug> {
  const site = await requireSite();
  if (site !== DOCUMENTS_SITE) {
    notFound();
  }
  return site;
}
