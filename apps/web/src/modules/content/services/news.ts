import type { Where } from "payload";

import { getPayloadClient } from "../../../lib/payload-client";
import type { Media, News } from "../../../payload-types";
import type { TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import { isNewsSlug } from "../news";

/**
 * Published news of one site (Task 5.3). The tenant is always the one resolved from the request host. Every read is
 * made as a visitor (no user, access checked), so a draft is never returned, and the result is reduced to what the
 * pages show.
 */

/** Three rows of three cards on a wide screen. */
export const NEWS_PER_PAGE = 9;

/** One row: a glimpse of the other site, not a second list. */
export const MAX_HIGHLIGHTS = 3;

/** `url` is a path every site answers, or the public bucket's address: it works on the other site too. */
export type NewsImage = {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
};

export type NewsCard = {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  /** ISO date; `formatNewsDate` gives what visitors read. */
  readonly publishedOn: string;
  readonly featured: boolean;
  /** Cropped to one shape, so the cards of a list line up. */
  readonly image: NewsImage | null;
};

export type NewsArticle = NewsCard & {
  readonly content: News["content"];
  /** The whole image, not cropped. */
  readonly fullImage: NewsImage | null;
};

const CARD_FIELDS = {
  slug: true,
  title: true,
  summary: true,
  publishedOn: true,
  featured: true,
  image: true,
} as const;

/** The given size of an image, or its original file when that size was not made. Null when there is no image. */
function toImage(image: number | Media | null | undefined, size: "large" | "share") {
  if (typeof image !== "object" || image === null) {
    return null;
  }
  const resized = image.sizes?.[size];
  const { url, width, height } = resized?.url ? resized : image;
  return url && width && height ? { url, width, height, alt: image.alt } : null;
}

function toCard(doc: Pick<News, keyof typeof CARD_FIELDS>): NewsCard {
  return {
    slug: doc.slug,
    title: doc.title,
    summary: doc.summary,
    publishedOn: doc.publishedOn,
    featured: doc.featured === true,
    image: toImage(doc.image, "share"),
  };
}

// Two articles may share a date: the id keeps their order, so an article is on one page only.
const NEWEST_FIRST = ["-publishedOn", "-id"];

async function findCards(
  where: Where,
  { sort, limit, page = 1 }: { sort: string[]; limit: number; page?: number },
): Promise<NewsCard[]> {
  const payload = await getPayloadClient();
  const result = await payload.find({
    collection: "news",
    where,
    select: CARD_FIELDS,
    sort,
    limit,
    page,
    draft: false,
    // The image, read with a visitor's rights like the article itself.
    depth: 1,
    overrideAccess: false,
  });
  return result.docs.map(toCard);
}

/** One page of the list: featured articles first, then the newest. A page past the last one is empty. */
export async function findPublishedNews(tenant: TenantSlug, page: number): Promise<NewsCard[]> {
  return findCards(
    { tenant: { equals: await findTenantId(tenant) } },
    { sort: ["-featured", ...NEWEST_FIRST], limit: NEWS_PER_PAGE, page },
  );
}

/** The published articles of `tenant` that its managers chose to show on the other site, newest first. */
export async function findNewsHighlightedBy(tenant: TenantSlug): Promise<NewsCard[]> {
  return findCards(
    {
      and: [
        { tenant: { equals: await findTenantId(tenant) } },
        { highlightOnOtherSite: { equals: true } },
      ],
    },
    { sort: NEWEST_FIRST, limit: MAX_HIGHLIGHTS },
  );
}

/** Lets the cached reads refuse unknown addresses and page numbers before caching anything for them (as for pages). */
export async function findPublishedNewsSlugs(tenant: TenantSlug): Promise<string[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "news",
    where: { tenant: { equals: tenantId } },
    select: { slug: true },
    draft: false,
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return result.docs.map((article) => article.slug);
}

export async function findPublishedNewsArticle(
  tenant: TenantSlug,
  slug: string,
): Promise<NewsArticle | null> {
  if (!isNewsSlug(slug)) {
    return null;
  }
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "news",
    where: { and: [{ tenant: { equals: tenantId } }, { slug: { equals: slug } }] },
    draft: false,
    depth: 1,
    limit: 1,
    overrideAccess: false,
  });
  const article = result.docs[0];
  return article === undefined
    ? null
    : {
        ...toCard(article),
        content: article.content,
        fullImage: toImage(article.image, "large"),
      };
}
