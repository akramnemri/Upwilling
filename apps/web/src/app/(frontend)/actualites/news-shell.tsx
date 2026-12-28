import {
  Breadcrumbs,
  Container,
  Section,
  type BreadcrumbLink,
} from "@upwilling/design-system/react";
import type { ReactNode } from "react";

import { NEWS_PATH } from "../../../modules/content";
import { SiteLayout } from "../../../modules/content/server";
import type { TenantSlug } from "../../../modules/core";

export const NEWS_LINK: BreadcrumbLink = { label: "Actualités", href: NEWS_PATH };

/** The frame of the news pages (Task 5.3): header, breadcrumb, content, footer. */
export function NewsShell({
  tenant,
  parents = [],
  current,
  children,
}: Readonly<{
  tenant: TenantSlug;
  /** Pages between the home page and this one. */
  parents?: readonly BreadcrumbLink[];
  current: string;
  children: ReactNode;
}>) {
  return (
    <SiteLayout tenant={tenant}>
      <Section as="div" spacing="sm">
        <Container>
          <Breadcrumbs
            label="Fil d’Ariane"
            items={[{ label: "Accueil", href: "/" }, ...parents]}
            current={current}
          />
        </Container>
      </Section>
      {children}
    </SiteLayout>
  );
}
