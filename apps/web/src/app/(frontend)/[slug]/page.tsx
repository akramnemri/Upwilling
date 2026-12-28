import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { buildPageMetadata, HOME_PAGE_SLUG, SiteLayout } from "../../../modules/content";
import { getPublishedPage, PageContent } from "../../../modules/content/server";
import { resolveHost } from "../../../modules/core";

// Rendered per request (the site comes from the Host header), from page data cached in this container and
// refreshed by the worker after each edit (Task 3.5b). No `dynamic = "force-dynamic"`: it would switch the data
// cache off (`fetchCache: "force-no-store"`).

type Params = Promise<{ slug: string }>;

/** The published page of the site whose host received the request, or null. */
async function requestedPage(params: Params) {
  const rawHost = (await headers()).get("host");
  const { DEPLOY_ENV: deployEnv } = getEnv();
  const target = resolveHost(rawHost, deployEnv);
  if (target?.kind !== "site") {
    return null;
  }
  const page = await getPublishedPage(target.tenant, (await params).slug);
  return page === null ? null : { page, request: { target, rawHost, deployEnv } };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = await requestedPage(params);
  return found === null ? {} : buildPageMetadata(found.page, found.request);
}

/** A published page of the requesting site (Task 3.2); the other site's pages never show here. */
export default async function CmsPage({ params }: { params: Params }) {
  const found = await requestedPage(params);
  if (found === null) {
    notFound();
  }
  // The home page has one address: `/`.
  if (found.page.slug === HOME_PAGE_SLUG) {
    redirect("/");
  }
  return (
    <SiteLayout tenant={found.request.target.tenant}>
      <PageContent page={found.page} />
    </SiteLayout>
  );
}
