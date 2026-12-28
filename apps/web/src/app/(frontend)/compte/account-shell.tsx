import { Container, Heading, Section, Stack } from "@upwilling/design-system/react";
import type { ReactNode } from "react";

import { SiteLayout } from "../../../modules/content/server";
import type { TenantSlug } from "../../../modules/core";

/** The frame of every account page (Task 3.4b): the site's header and footer, a narrow column, one title. */
export function AccountShell({
  tenant,
  title,
  children,
}: Readonly<{ tenant: TenantSlug; title: string; children: ReactNode }>) {
  return (
    <SiteLayout tenant={tenant}>
      <Section spacing="lg" aria-labelledby="titre-compte">
        <Container width="prose">
          <Stack gap="6">
            <Heading level={1} id="titre-compte" size="4xl">
              {title}
            </Heading>
            {children}
          </Stack>
        </Container>
      </Section>
    </SiteLayout>
  );
}

/** Account pages are personal: never indexed. */
export const ACCOUNT_ROBOTS = { index: false, follow: false } as const;
