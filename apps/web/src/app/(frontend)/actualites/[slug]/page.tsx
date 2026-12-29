import { RichText } from "@payloadcms/richtext-lexical/react";
import {
  Badge,
  ButtonLink,
  Container,
  Heading,
  Section,
  Stack,
  Text,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { buildRouteMetadata, formatNewsDate, NEWS_PATH } from "../../../../modules/content";
import {
  BreadcrumbLayout,
  getNewsArticle,
  redirectOrNotFound,
  requestedSite,
} from "../../../../modules/content/server";
import { requireSite } from "../../../../modules/core/server";
import { NewsPicture } from "../news-image";

type Props = Readonly<{ params: Promise<{ slug: string }> }>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = await getNewsArticle(await requireSite(), (await params).slug);
  const site = await requestedSite();
  return article === null || site === null
    ? {}
    : buildRouteMetadata(site, {
        title: article.title,
        description: article.summary,
        path: `${NEWS_PATH}/${article.slug}`,
        image: article.image,
      });
}

/** One article of the requesting site (Task 5.3; CB-05); the other site's articles never show here. */
export default async function NewsArticlePage({ params }: Props) {
  const tenant = await requireSite();
  const { slug } = await params;
  const article = await getNewsArticle(tenant, slug);
  if (article === null) {
    return redirectOrNotFound(tenant, `${NEWS_PATH}/${slug}`);
  }
  const { date, dateTime } = formatNewsDate(article.publishedOn);

  return (
    <BreadcrumbLayout
      tenant={tenant}
      parents={[{ label: "Actualités", href: NEWS_PATH }]}
      current={article.title}
    >
      <Section as="div" spacing="sm">
        <Container width="prose">
          <Stack as="article" gap="6">
            <Stack gap="3">
              <Stack direction="row" gap="2" align="center" wrap>
                {article.featured && <Badge tone="info">À la une</Badge>}
                <Text as="span" size="sm" tone="muted">
                  <time dateTime={dateTime}>{date}</time>
                </Text>
              </Stack>
              <Heading level={1} size="5xl">
                {article.title}
              </Heading>
              <Text size="lg" tone="muted">
                {article.summary}
              </Text>
            </Stack>
            {article.fullImage !== null && (
              <NewsPicture image={article.fullImage} priority className="rounded-xl" />
            )}
            <div data-rich-text="">
              <RichText data={article.content} disableContainer />
            </div>
            <div className="flex">
              <ButtonLink href={NEWS_PATH} variant="secondary">
                Toutes les actualités
              </ButtonLink>
            </div>
          </Stack>
        </Container>
      </Section>
    </BreadcrumbLayout>
  );
}
