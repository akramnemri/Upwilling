import type { Metadata } from "next";

import type { Env } from "../../lib/env";
import { normalizeHost, siteUrl, type HostTarget, type TenantSlug } from "../core";
import { UNDER_CONSTRUCTION } from "./under-construction";

export const NO_INDEX = { index: false, follow: false } as const;

/** A request for one of the public sites (services/requested-site.ts). */
export type SiteRequest = {
  target: HostTarget & { kind: "site" };
  /** The site's public address, for absolute links; null when it cannot be told. */
  origin: string | null;
  indexable: boolean;
};

/** Metadata shared by every page of the requested site; `null`: a host without a public site. */
export function buildSiteMetadata(request: SiteRequest | null): Metadata {
  if (request === null) {
    return { title: "UpWilling", robots: NO_INDEX };
  }

  const { target, origin, indexable } = request;
  const content = UNDER_CONSTRUCTION[target.tenant];
  return {
    ...(origin === null ? {} : { metadataBase: new URL(origin) }),
    title: content.metaTitle,
    description: content.description,
    applicationName: content.siteName,
    robots: indexable ? { index: true, follow: true } : NO_INDEX,
    icons: {
      icon: [{ url: content.icon.src, type: content.icon.type }],
      ...(content.appleIcon === null ? {} : { apple: content.appleIcon }),
    },
    openGraph: {
      type: "website",
      locale: "fr_FR",
      siteName: content.siteName,
      title: content.metaTitle,
      description: content.description,
      ...(origin === null
        ? {}
        : {
            images: [
              {
                url: content.ogImage.src,
                width: content.ogImage.width,
                height: content.ogImage.height,
                alt: content.siteName,
              },
            ],
          }),
    },
    twitter: { card: "summary_large_image" },
  };
}

type ShareImage = { url: string; alt: string; width?: number; height?: number };

/**
 * Metadata of one page of the site (Task 5.2): its title and description, for search engines and for sharing, and
 * its one official address (`canonical`). Complete on purpose: Next.js replaces the layout's `openGraph` with the
 * page's, it does not merge them.
 */
export function buildRouteMetadata(
  request: SiteRequest,
  page: {
    /** The site's name is added to it. */
    title: string;
    /** Replaces the title and the site's name together (SEO tab). */
    fullTitle?: string;
    description?: string;
    /** Address on the site, without parameters: `/a-propos`. */
    path: string;
    image?: ShareImage | null;
    /** False for a page that no search engine should keep, even in production. */
    indexed?: boolean;
  },
): Metadata {
  const site = buildSiteMetadata(request);
  const title =
    page.fullTitle ?? `${page.title} — ${UNDER_CONSTRUCTION[request.target.tenant].siteName}`;
  const description = page.description ? { description: page.description } : {};
  return {
    ...site,
    title,
    ...description,
    ...(page.indexed === false ? { robots: NO_INDEX } : {}),
    // Relative addresses are completed with the site's own origin (`metadataBase`).
    ...(request.origin === null ? {} : { alternates: { canonical: page.path } }),
    openGraph: {
      ...site.openGraph,
      title,
      ...description,
      ...(request.origin === null ? {} : { url: page.path }),
      ...(page.image ? { images: [page.image] } : {}),
    },
  };
}

/**
 * The public address of a site. Deployed sites: the configured one, never the request's Host, which the proxy may
 * have rewritten (ADR-025, core `siteUrl`). Locally: the address in use, with its port. Null when it is not a plain
 * hostname.
 */
export function siteOrigin(
  tenant: TenantSlug,
  rawHost: string | null,
  env: Pick<Env, "DEPLOY_ENV" | "SITE_URL_UPWILLING" | "SITE_URL_CAREERBOOST">,
): string | null {
  if (env.DEPLOY_ENV !== "local") {
    return siteUrl(tenant, env);
  }
  const host = normalizeHost(rawHost);
  if (host === null || rawHost === null) {
    return null;
  }
  const port = /:(\d{1,5})$/.exec(rawHost.trim())?.[1];
  return port === undefined ? `http://${host}` : `http://${host}:${port}`;
}
