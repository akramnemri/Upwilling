import { notFound } from "next/navigation";

import type { TenantSlug } from "../../core";
import { requireSite } from "../../core/server";
import { CATALOG_SITE } from "../definitions";

/** The academy, when its host received the request; every other host answers 404 (Host header only). */
export async function requireCatalogSite(): Promise<TenantSlug> {
  const site = await requireSite();
  if (site !== CATALOG_SITE) {
    notFound();
  }
  return site;
}
