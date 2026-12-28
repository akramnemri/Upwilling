import { unstable_cache } from "next/cache";

import { cacheTag, TENANT_SLUGS, WHOLE_COLLECTION, type TenantSlug } from "../../core";
import { PUBLISHED_PAGE_TTL_SECONDS } from "./cached-pages";
import {
  findNewsHighlightedBy,
  findPublishedNews,
  findPublishedNewsArticle,
  findPublishedNewsSlugs,
  NEWS_PER_PAGE,
  type NewsArticle,
  type NewsCard,
} from "./news";

/**
 * Cached reads of the news for the web containers: same mechanism and hourly safety net as the pages
 * (`cached-pages.ts`, Task 3.5b). An unknown address or page number is answered from the cached list of addresses,
 * so what a visitor types cannot fill the cache.
 */
function cached<Result>(
  read: () => Promise<Result>,
  key: readonly string[],
  tag: string,
): Promise<Result> {
  return unstable_cache(read, [...key], { tags: [tag], revalidate: PUBLISHED_PAGE_TTL_SECONDS })();
}

const allNews = (tenant: TenantSlug) => cacheTag(tenant, "news", WHOLE_COLLECTION);

const newsSlugs = (tenant: TenantSlug) =>
  cached(() => findPublishedNewsSlugs(tenant), ["content:news-slugs", tenant], allNews(tenant));

export type NewsPage = { readonly articles: readonly NewsCard[]; readonly totalPages: number };

/** One page of a site's news, or null when the list has no such page. The first page exists even when empty. */
export async function getNewsPage(tenant: TenantSlug, page: number): Promise<NewsPage | null> {
  const total = (await newsSlugs(tenant)).length;
  const totalPages = Math.max(1, Math.ceil(total / NEWS_PER_PAGE));
  if (page > totalPages) {
    return null;
  }
  const articles = await cached(
    () => findPublishedNews(tenant, page),
    ["content:news-page", tenant, String(page)],
    allNews(tenant),
  );
  return { articles, totalPages };
}

export async function getNewsArticle(
  tenant: TenantSlug,
  slug: string,
): Promise<NewsArticle | null> {
  if (!(await newsSlugs(tenant)).includes(slug)) {
    return null;
  }
  return cached(
    () => findPublishedNewsArticle(tenant, slug),
    ["content:news-article", tenant, slug],
    cacheTag(tenant, "news", slug),
  );
}

export type HighlightedNews = { readonly from: TenantSlug; readonly articles: readonly NewsCard[] };

/**
 * What the other site chose to show on `tenant`. Tagged for `tenant`, whose container holds it: a change to a
 * highlighted article refreshes both sites (core revalidation hooks).
 */
export async function getHighlightedNews(tenant: TenantSlug): Promise<HighlightedNews> {
  const from = TENANT_SLUGS.find((slug) => slug !== tenant) ?? tenant;
  const articles = await cached(
    () => findNewsHighlightedBy(from),
    ["content:news-highlights", tenant],
    allNews(tenant),
  );
  return { from, articles };
}
