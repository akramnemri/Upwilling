import { notFound } from "next/navigation";

import type { TenantSlug } from "../../core";
import { requireSite } from "../../core/server";
import { LMS_SITE } from "../definitions";

/** The academy, when its host received the request; every other host answers 404 (Host header only). */
export async function requireLmsSite(): Promise<TenantSlug> {
  const site = await requireSite();
  if (site !== LMS_SITE) {
    notFound();
  }
  return site;
}
