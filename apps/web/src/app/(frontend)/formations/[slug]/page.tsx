import { RichText } from "@payloadcms/richtext-lexical/react";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  Chip,
  Container,
  Heading,
  Link,
  Section,
  Stack,
  Text,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import {
  CATALOG_PATH,
  FORMATS,
  formatDuration,
  formatPrice,
  labelOf,
  LEVELS,
  THEMES,
  TRAINERS_PATH,
  VAT_NOTE,
} from "../../../../modules/catalog";
import {
  getPublishedTraining,
  requireCatalogSite,
  type TrainingDetail,
} from "../../../../modules/catalog/server";
import { buildRouteMetadata } from "../../../../modules/content";
import { redirectOrNotFound, requestedSite } from "../../../../modules/content/server";
import { inCompanyRequestHref } from "../../../../modules/forms";
import { CATALOG_PARENT, CatalogShell } from "../catalog-shell";
import { UpcomingSessions } from "./upcoming-sessions";

type Props = Readonly<{ params: Promise<{ slug: string }> }>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tenant = await requireCatalogSite();
  const training = await getPublishedTraining(tenant, (await params).slug);
  const site = await requestedSite();
  return training === null || site === null
    ? {}
    : buildRouteMetadata(site, {
        title: training.title,
        description: training.summary,
        path: `${CATALOG_PATH}/${training.slug}`,
      });
}

/** One training (Tasks 6.1, 6.2; AC-02, AC-05), with its next sessions. */
export default async function TrainingPage({ params }: Props) {
  const tenant = await requireCatalogSite();
  const { slug } = await params;
  const training = await getPublishedTraining(tenant, slug);
  if (training === null) {
    return redirectOrNotFound(tenant, `${CATALOG_PATH}/${slug}`);
  }

  return (
    <CatalogShell tenant={tenant} parents={[CATALOG_PARENT]} current={training.title}>
      <Section as="div" spacing="sm">
        <Container>
          <div className="grid gap-gap-lg lg:grid-cols-3">
            <Stack gap="8" className="lg:col-span-2">
              <Stack gap="4">
                <Stack direction="row" gap="2" wrap>
                  <Badge>{labelOf(LEVELS, training.level)}</Badge>
                  <Chip>{labelOf(THEMES, training.theme)}</Chip>
                </Stack>
                <Heading level={1} size="5xl">
                  {training.title}
                </Heading>
                <Text size="lg" tone="muted">
                  {training.summary}
                </Text>
              </Stack>
              <TextSection title="Objectifs" text={training.objectives} />
              <TextSection title="Programme" text={training.programme} />
              <TextSection title="Prérequis" text={training.prerequisites} />
              <UpcomingSessions
                tenant={tenant}
                trainingSlug={training.slug}
                hasPrice={training.price.kind === "fixed"}
              />
            </Stack>
            <Stack gap="6">
              <PracticalCard training={training} />
              <Card as="div">
                <CardHeader>
                  <Heading level={2} size="xl">
                    Pour votre entreprise
                  </Heading>
                </CardHeader>
                <CardBody>
                  <Text tone="muted">Cette formation peut être organisée pour vos équipes.</Text>
                  <Link href={inCompanyRequestHref(training.slug)}>Demander un devis</Link>
                </CardBody>
              </Card>
              {training.trainer !== null && (
                <Card as="div">
                  <CardHeader>
                    <Heading level={2} size="xl">
                      Votre formateur ou formatrice
                    </Heading>
                  </CardHeader>
                  <CardBody>
                    <Link href={`${TRAINERS_PATH}/${training.trainer.slug}`}>
                      {training.trainer.name}
                    </Link>
                    <Text tone="muted">{training.trainer.headline}</Text>
                  </CardBody>
                </Card>
              )}
            </Stack>
          </div>
        </Container>
      </Section>
    </CatalogShell>
  );
}

function TextSection({
  title,
  text,
}: Readonly<{ title: string; text: TrainingDetail["programme"] }>) {
  return (
    <Stack as="section" gap="3">
      <Heading level={2}>{title}</Heading>
      <div data-rich-text="" className="max-w-prose">
        <RichText data={text} disableContainer />
      </div>
    </Stack>
  );
}

function PracticalCard({ training }: Readonly<{ training: TrainingDetail }>) {
  return (
    <Card as="div">
      <CardHeader>
        <Heading level={2} size="xl">
          En pratique
        </Heading>
      </CardHeader>
      <CardBody>
        <dl className="flex flex-col gap-4">
          <Fact term="Durée">{formatDuration(training.durationHours)}</Fact>
          <Fact term="Format">{labelOf(FORMATS, training.format)}</Fact>
          <Fact term="Niveau">{labelOf(LEVELS, training.level)}</Fact>
          <Fact term="Prix">
            <Text as="span" size="xl" weight="bold">
              {formatPrice(training.price)}
            </Text>
            {training.price.kind === "fixed" && (
              <Text size="sm" tone="muted">
                {VAT_NOTE}
              </Text>
            )}
          </Fact>
        </dl>
      </CardBody>
    </Card>
  );
}

function Fact({ term, children }: Readonly<{ term: string; children: ReactNode }>) {
  return (
    <div>
      <dt className="text-sm text-text-muted">{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}
