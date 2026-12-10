import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { getEnv } from "../../lib/env";
import { UNDER_CONSTRUCTION, UnderConstructionPage } from "../../modules/content";
import { resolveHost } from "../../modules/core";
import { getSiteFeatures } from "../../modules/core/server";

// Public sites: branded "under construction" page (Task 1.2). Admin host: Payload's admin (Task 3.1).
export default async function HomePage() {
  const requestHeaders = await headers();
  // The proxy already refuses unknown hosts; resolving again here keeps the page safe on its own.
  const target = resolveHost(requestHeaders.get("host"), getEnv().DEPLOY_ENV);
  if (target === null) {
    notFound();
  }

  if (target.kind === "site") {
    // Kill switches (Task 3.5c), cached in this container and refreshed when the site's settings change.
    const features = await getSiteFeatures(target.tenant);
    return (
      <UnderConstructionPage
        content={UNDER_CONSTRUCTION[target.tenant]}
        contactShown={features.demoSection}
      />
    );
  }

  // The hooks host never reaches this page (core resolveRoute serves only /api/webhooks there).
  redirect("/admin");
}
