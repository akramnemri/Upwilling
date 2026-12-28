import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { getEnv } from "../../lib/env";
import {
  buildPageMetadata,
  SiteLayout,
  UNDER_CONSTRUCTION,
  UnderConstructionPage,
} from "../../modules/content";
import { getHomePage, PageContent } from "../../modules/content/server";
import { resolveHost } from "../../modules/core";
import { getSiteFeatures } from "../../modules/core/server";

export async function generateMetadata(): Promise<Metadata> {
  const rawHost = (await headers()).get("host");
  const { DEPLOY_ENV: deployEnv } = getEnv();
  const target = resolveHost(rawHost, deployEnv);
  const page = target?.kind === "site" ? await getHomePage(target.tenant) : null;
  return target?.kind === "site" && page !== null
    ? buildPageMetadata(page, { target, rawHost, deployEnv })
    : {};
}

// Public sites: the home page published in the admin (Task 5.1), or the branded "under construction" page
// (Task 1.2) until there is one. Admin host: Payload's admin (Task 3.1).
export default async function HomePage() {
  const requestHeaders = await headers();
  // The proxy already refuses unknown hosts; resolving again here keeps the page safe on its own.
  const target = resolveHost(requestHeaders.get("host"), getEnv().DEPLOY_ENV);
  if (target === null) {
    notFound();
  }

  if (target.kind === "site") {
    // Kill switches (Task 3.5c), cached in this container and refreshed when the site's settings change.
    const [page, features] = await Promise.all([
      getHomePage(target.tenant),
      getSiteFeatures(target.tenant),
    ]);
    return page === null ? (
      <UnderConstructionPage
        content={UNDER_CONSTRUCTION[target.tenant]}
        contactShown={features.demoSection}
      />
    ) : (
      <SiteLayout tenant={target.tenant}>
        <PageContent page={page} />
      </SiteLayout>
    );
  }

  // The hooks host never reaches this page (core resolveRoute serves only /api/webhooks there).
  redirect("/admin");
}
