import {
  Breadcrumbs,
  Container,
  Section,
  type BreadcrumbLink,
} from "@upwilling/design-system/react";
import type { ReactNode } from "react";

import type { TenantSlug } from "../../core";
import { SiteLayout } from "./SiteLayout";

/** The frame of a page below the home page (catalogue, news): header, breadcrumb, content, footer. */
export function BreadcrumbLayout({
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
