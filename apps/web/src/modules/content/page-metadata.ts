import type { Metadata } from "next";

import type { Page } from "../../payload-types";
import { HOME_PAGE_SLUG } from "./page-rules";
import { buildRouteMetadata, type SiteRequest } from "./site-metadata";

/** Search and sharing metadata of a CMS page (Task 5.1): its SEO tab over the page's own title. */
export function buildPageMetadata(page: Page, request: SiteRequest): Metadata {
  return buildRouteMetadata(request, {
    title: page.title,
    ...(page.seo?.title ? { fullTitle: page.seo.title } : {}),
    ...(page.seo?.description ? { description: page.seo.description } : {}),
    path: page.slug === HOME_PAGE_SLUG ? "/" : `/${page.slug}`,
    image: shareImage(page),
  });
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
