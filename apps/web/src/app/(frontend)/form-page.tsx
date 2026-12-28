import { Container, Heading, Section, Stack, Text } from "@upwilling/design-system/react";
import type { ReactNode } from "react";

import { SiteLayout } from "../../modules/content/server";
import type { TenantSlug } from "../../modules/core";

/** The frame of a public form page (Task 5.4): the site's header and footer, a narrow column, a title, an intro. */
export function FormPage({
  tenant,
  title,
  intro,
  children,
}: Readonly<{ tenant: TenantSlug; title: string; intro: string; children: ReactNode }>) {
  return (
    <SiteLayout tenant={tenant}>
      <Section spacing="lg" aria-labelledby="titre-formulaire">
        <Container width="prose">
          <Stack gap="6">
            <Heading level={1} id="titre-formulaire" size="4xl">
              {title}
            </Heading>
            <Text>{intro}</Text>
            {children}
          </Stack>
        </Container>
      </Section>
    </SiteLayout>
  );
}
