import { notFound } from "next/navigation";

import type { TenantSlug } from "../../core";
import { requireSite } from "../../core/server";
import { MEMBERSHIP_SITE } from "../definitions";

/** The association, when its host received the request; every other host answers 404 (Host header only). */
export async function requireMembershipSite(): Promise<TenantSlug> {
  const site = await requireSite();
  if (site !== MEMBERSHIP_SITE) {
    notFound();
  }
  return site;
}
