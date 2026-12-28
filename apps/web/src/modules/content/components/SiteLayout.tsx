import type { ReactNode } from "react";

import type { TenantSlug } from "../../core";
import { getSiteFrame } from "../services/site-frame";
import { SiteFrame } from "./SiteFrame";

/**
 * The frame of every public page: the site's own header and footer, as edited in the admin (Task 5.2). The tenant
 * comes from the request host (the caller resolves it).
 */
export async function SiteLayout({
  tenant,
  children,
}: Readonly<{ tenant: TenantSlug; children: ReactNode }>) {
  const { chrome } = await getSiteFrame(tenant);
  return (
    <SiteFrame tenant={tenant} chrome={chrome}>
      {children}
    </SiteFrame>
  );
}
