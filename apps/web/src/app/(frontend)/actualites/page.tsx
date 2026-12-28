import {
  ButtonLink,
  Container,
  EmptyState,
  Heading,
  NewsGrid,
  Section,
  Stack,
  Text,
  type NewsItem,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getEnv } from "../../../lib/env";
import {
  buildRouteMetadata,
  formatNewsDate,
  NEWS_PATH,
  newsHref,
  parseNewsPage,
  UNDER_CONSTRUCTION,
} from "../../../modules/content";
import {
  getHighlightedNews,
  getNewsPage,
  requestedSite,
  type NewsCard,
} from "../../../modules/content/server";
import type { TenantSlug } from "../../../modules/core";
import { otherSiteUrl, requireSite } from "../../../modules/core/server";
import { NewsPicture } from "./news-image";
import { NewsShell } from "./news-shell";

// Rendered per request (Host header, page number) from cached data, like the CMS pages. No loading.tsx on purpose:
// it would stream the page, and an unknown page number would then answer 200 instead of 404.

type Props = Readonly<{ searchParams: Promise<{ page?: string | string[] }> }>;

const TITLE = "Actualités";

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const tenant = await requireSite();
  const site = await requestedSite();
  if (site === null) {
    return {};
  }
  const page = parseNewsPage((await searchParams).page) ?? 1;
  return buildRouteMetadata(site, {
    title: page > 1 ? `${TITLE} (page ${page})` : TITLE,
    description: `Les actualités de ${UNDER_CONSTRUCTION[tenant].siteName}.`,
    path: newsHref(page),
  });
}

/** The news of the requesting site (Task 5.3; CB-05), featured first, page number in the address. */
export default async function NewsListPage({ searchParams }: Props) {
  const tenant = await requireSite();
  const page = parseNewsPage((await searchParams).page);
  const news = page === null ? null : await getNewsPage(tenant, page);
  if (page === null || news === null) {
    notFound();
  }
  const { articles, totalPages } = news;

  return (
    <NewsShell tenant={tenant} current={TITLE}>
      <Section as="div" spacing="sm">
        <Container>
          <Stack gap="8">
            <Heading level={1} size="5xl">
              {TITLE}
            </Heading>
            {articles.length === 0 && (
              <EmptyState
                titleLevel={2}
                title="Aucune actualité pour le moment"
                description="Revenez bientôt : les prochaines nouvelles s’afficheront ici."
              />
            )}
          </Stack>
        </Container>
      </Section>
      {articles.length > 0 && (
        <NewsGrid
          title={totalPages > 1 ? `Nos nouvelles, page ${page} sur ${totalPages}` : "Nos nouvelles"}
          items={articles.map((article) => toItem(article))}
        />
      )}
      <Pagination page={page} totalPages={totalPages} />
      {page === 1 && <OtherSiteNews tenant={tenant} />}
    </NewsShell>
  );
}

function toItem(article: NewsCard, origin = ""): NewsItem {
  return {
    title: article.title,
    href: `${origin}${NEWS_PATH}/${article.slug}`,
    excerpt: article.summary,
    // On its own site only: « à la une » there says nothing about this one.
    ...(article.featured && origin === "" ? { tag: "À la une" } : {}),
    ...formatNewsDate(article.publishedOn),
    ...(article.image === null ? {} : { media: <NewsPicture image={article.image} decorative /> }),
  };
}

function Pagination({ page, totalPages }: Readonly<{ page: number; totalPages: number }>) {
  if (totalPages <= 1) {
    return null;
  }
  return (
    <Section as="div" spacing="sm">
      <Container as="nav" aria-label="Pages des actualités">
        <Stack direction="row" gap="4" align="center" justify="center" wrap>
          {page > 1 && (
            <ButtonLink href={newsHref(page - 1)} variant="secondary">
              Page précédente
            </ButtonLink>
          )}
          <Text as="span" aria-current="page">
            Page {page} sur {totalPages}
          </Text>
          {page < totalPages && (
            <ButtonLink href={newsHref(page + 1)} variant="secondary">
              Page suivante
            </ButtonLink>
          )}
        </Stack>
      </Container>
    </Section>
  );
}

/** What the other site's managers chose to show here: links to its own pages, so each article has one address. */
async function OtherSiteNews({ tenant }: Readonly<{ tenant: TenantSlug }>) {
  const { from, articles } = await getHighlightedNews(tenant);
  const origin = otherSiteUrl(from, getEnv());
  if (articles.length === 0 || origin === null) {
    return null;
  }
  const { siteName } = UNDER_CONSTRUCTION[from];
  return (
    <NewsGrid
      background="muted"
      title={`Sur le site ${siteName}`}
      lead="Ces actualités s’ouvrent sur cet autre site."
      items={articles.map((article) => toItem(article, origin))}
    />
  );
}
