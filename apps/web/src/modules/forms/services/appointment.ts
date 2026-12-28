import { unstable_cache } from "next/cache";

import { normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { cacheTag, SITE_SETTINGS_KEY, type TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import { siteOffersForm } from "../definitions";

/** Same hourly safety net as the site's other settings (core site-features.ts). */
const APPOINTMENT_TTL_SECONDS = 3600;

/** Read as a visitor: site settings are public values. */
async function findAppointmentUrl(tenant: TenantSlug): Promise<string | null> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const { docs } = await payload.find({
    collection: "site-settings",
    where: { tenant: { equals: tenantId } },
    select: { appointmentUrl: true },
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  return docs[0]?.appointmentUrl || null;
}

/**
 * Where visitors of the academy book an appointment (Task 6.3, AC-17), or null: not set, or the association's site.
 * The link is an extra on the contact page: when it cannot be read, the page does without it.
 */
export async function getAppointmentUrl(tenant: TenantSlug): Promise<string | null> {
  if (!siteOffersForm(tenant, "inCompanyRequest")) {
    return null;
  }
  try {
    return await unstable_cache(
      () => findAppointmentUrl(tenant),
      ["forms:appointment-url", tenant],
      {
        tags: [cacheTag(tenant, "site-settings", SITE_SETTINGS_KEY)],
        revalidate: APPOINTMENT_TTL_SECONDS,
      },
    )();
  } catch (error) {
    getLogger().error(
      { operation: "forms.appointmentUrl", tenant, err: normalizeError(error) },
      "appointment link not shown",
    );
    return null;
  }
}
