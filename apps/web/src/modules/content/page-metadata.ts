import type { Metadata } from "next";

import type { DeployEnv } from "../../lib/env";
import type { Page } from "../../payload-types";
import type { HostTarget } from "../core";
import { buildSiteMetadata } from "./site-metadata";
import { UNDER_CONSTRUCTION } from "./under-construction";

/**
 * Search and sharing metadata of a CMS page (Task 5.1), over the site's own (`buildSiteMetadata`). Complete on
 * purpose: Next.js replaces the layout's `openGraph` with the page's, it does not merge them. Canonical addresses
 * and the sitemap come with Task 5.2.
 */
export function buildPageMetadata(
  page: Page,
  request: { target: HostTarget & { kind: "site" }; rawHost: string | null; deployEnv: DeployEnv },
): Metadata {
  const site = buildSiteMetadata(request);
  const { siteName } = UNDER_CONSTRUCTION[request.target.tenant];
  const title = page.seo?.title || `${page.title} — ${siteName}`;
  const description = page.seo?.description || site.description;
  const image = shareImage(page);

  return {
    ...site,
    title,
    ...(description ? { description } : {}),
    openGraph: {
      ...site.openGraph,
      title,
      ...(description ? { description } : {}),
      // Relative addresses are completed with the site's own origin (`metadataBase`).
      ...(image === null ? {} : { images: [image] }),
    },
    ...(image === null ? {} : { twitter: { card: "summary_large_image" } }),
  };
}

function shareImage(page: Page) {
  const media = page.seo?.image;
  if (typeof media !== "object" || media === null) {
    return null;
  }
  const file = media.sizes?.share?.url ? media.sizes.share : media;
  return file.url
    ? {
        url: file.url,
        alt: media.alt,
        ...(file.width && file.height ? { width: file.width, height: file.height } : {}),
      }
    : null;
}
