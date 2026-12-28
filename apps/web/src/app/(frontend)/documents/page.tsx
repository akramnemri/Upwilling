import {
  Container,
  DocumentList,
  EmptyState,
  Heading,
  Section,
  Stack,
  Text,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { buildRouteMetadata, formatNewsDate, UNDER_CONSTRUCTION } from "../../../modules/content";
import { BreadcrumbLayout, requestedSite } from "../../../modules/content/server";
import { DOCUMENT_CATEGORIES, DOCUMENTS_PATH, formatFileSize } from "../../../modules/documents";
import { listPublicDocuments, requireDocumentsSite } from "../../../modules/documents/server";

const TITLE = "Documents officiels";

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await requireDocumentsSite();
  const site = await requestedSite();
  return site === null
    ? {}
    : buildRouteMetadata(site, {
        title: TITLE,
        description: `Les documents officiels de ${UNDER_CONSTRUCTION[tenant].siteName}, à télécharger.`,
        path: DOCUMENTS_PATH,
      });
}

/** The association's public documents (Task 5.7; CB-08), by category. Read from the database at every view. */
export default async function DocumentsPage() {
  const tenant = await requireDocumentsSite();
  const documents = await listPublicDocuments();
  const categories = DOCUMENT_CATEGORIES.map(({ value, label }) => ({
    value,
    label,
    items: documents
      .filter(({ category }) => category === value)
      .map((document) => ({
        title: document.title,
        href: `${DOCUMENTS_PATH}/${document.id}`,
        format: "PDF",
        size: formatFileSize(document.bytes),
        date: formatNewsDate(document.documentDate).date,
      })),
  })).filter(({ items }) => items.length > 0);

  return (
    <BreadcrumbLayout tenant={tenant} current={TITLE}>
      <Section as="div" spacing="sm">
        <Container>
          <Stack gap="8">
            <Heading level={1} size="5xl">
              {TITLE}
            </Heading>
            {categories.length === 0 ? (
              <EmptyState
                titleLevel={2}
                title="Aucun document pour le moment"
                description="Les documents de l’association s’afficheront ici."
              />
            ) : (
              <Text>Les documents de l’association, à lire ou à télécharger.</Text>
            )}
          </Stack>
        </Container>
      </Section>
      {categories.map(({ value, label, items }) => (
        <DocumentList key={value} title={label} items={items} width="xl" />
      ))}
    </BreadcrumbLayout>
  );
}
