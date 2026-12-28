import { Alert, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { getEnv } from "../../../lib/env";
import { getPayloadClient } from "../../../lib/payload-client";
import { buildRouteMetadata } from "../../../modules/content";
import { requestedSite } from "../../../modules/content/server";
import { FEATURE_COPY } from "../../../modules/core";
import { findTenantId, getSiteFeatures, turnstileKeys } from "../../../modules/core/server";
import { DONATE_PATH, MEMBERSHIP_SITE } from "../../../modules/membership";
import {
  DonationForm,
  mayOpenPayments,
  requireMembershipSite,
} from "../../../modules/membership/server";
import { FormPage } from "../form-page";

const TITLE = "Faire un don";

export async function generateMetadata(): Promise<Metadata> {
  const site = await requestedSite();
  return site?.target.tenant === MEMBERSHIP_SITE
    ? buildRouteMetadata(site, { title: TITLE, path: DONATE_PATH })
    : {};
}

/**
 * One-time donation (CB-04, Task 5.6): Career Boost only, 404 on the academy's site. Rendered per request (the Host header);
 * no `force-dynamic`, which would switch off the data cache that holds the site's kill switches (Task 3.5c).
 */
export default async function DonatePage() {
  const tenant = await requireMembershipSite();
  const [features, tenantId, payload] = await Promise.all([
    getSiteFeatures(tenant),
    findTenantId(tenant),
    getPayloadClient(),
  ]);
  const isOpen = features.donations && (await mayOpenPayments(payload, tenantId));
  return (
    <FormPage
      tenant={tenant}
      title={TITLE}
      intro="Soutenez les actions de Career Boost par un don ponctuel, sans créer de compte."
    >
      {isOpen ? (
        <>
          <Text>L’association ne délivre pas de reçu fiscal pour ce don.</Text>
          <DonationForm turnstileSiteKey={turnstileKeys(getEnv()).siteKey} />
        </>
      ) : (
        <Alert tone="info" title="Dons fermés">
          {FEATURE_COPY.donations.offMessage}
        </Alert>
      )}
    </FormPage>
  );
}
