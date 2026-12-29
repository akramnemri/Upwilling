import { RichText } from "@payloadcms/richtext-lexical/react";
import {
  Chip,
  Container,
  Eyebrow,
  Heading,
  Section,
  Stack,
  Text,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { TRAINERS_PATH } from "../../../../modules/catalog";
import { getPublishedTrainer, requireCatalogSite } from "../../../../modules/catalog/server";
import { buildRouteMetadata } from "../../../../modules/content";
import { redirectOrNotFound, requestedSite } from "../../../../modules/content/server";
import { CATALOG_PARENT, CatalogShell } from "../../formations/catalog-shell";
import { TrainingGrid } from "../../formations/training-grid";

type Props = Readonly<{ params: Promise<{ slug: string }> }>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tenant = await requireCatalogSite();
  const trainer = await getPublishedTrainer(tenant, (await params).slug);
  const site = await requestedSite();
  return trainer === null || site === null
    ? {}
    : buildRouteMetadata(site, {
        title: trainer.name,
        description: trainer.headline,
        path: `${TRAINERS_PATH}/${trainer.slug}`,
      });
}

/** A trainer's public profile (Task 6.1; AC-22): only what staff published, never a contact detail. */
export default async function TrainerPage({ params }: Props) {
  const tenant = await requireCatalogSite();
  const { slug } = await params;
  const trainer = await getPublishedTrainer(tenant, slug);
  if (trainer === null) {
    return redirectOrNotFound(tenant, `${TRAINERS_PATH}/${slug}`);
  }

  return (
    <CatalogShell tenant={tenant} parents={[CATALOG_PARENT]} current={trainer.name}>
      <Section as="div" spacing="sm">
        <Container>
          <Stack gap="8">
            <Stack gap="3">
              <Eyebrow>Formateurs et formatrices</Eyebrow>
              <Heading level={1} size="5xl">
                {trainer.name}
              </Heading>
              <Text size="lg" tone="muted">
                {trainer.headline}
              </Text>
            </Stack>
            {trainer.expertise.length > 0 && (
              <ul aria-label="Compétences" className="flex flex-wrap gap-2">
                {/* Typed by hand in the admin: the same word may be there twice. */}
                {[...new Set(trainer.expertise)].map((skill) => (
                  <li key={skill}>
                    <Chip>{skill}</Chip>
                  </li>
                ))}
              </ul>
            )}
            <Stack as="section" gap="3">
              <Heading level={2}>Présentation</Heading>
              <div data-rich-text="" className="max-w-prose">
                <RichText data={trainer.bio} disableContainer />
              </div>
            </Stack>
          </Stack>
        </Container>
      </Section>
      {trainer.trainings.length > 0 && (
        <TrainingGrid title="Ses formations" trainings={trainer.trainings} />
      )}
    </CatalogShell>
  );
}
