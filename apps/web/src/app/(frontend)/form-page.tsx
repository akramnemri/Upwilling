import { Container, Heading, Section, Stack, Text } from "@upwilling/design-system/react";
import type { ReactNode } from "react";

import { SITE_CHROME, SiteLayout, type SiteChromeContent } from "../../modules/content";
import type { TenantSlug } from "../../modules/core";
import { FORM_PATHS, siteOffersForm } from "../../modules/forms";

const CONTACT_LINK = { label: "Nous contacter", href: FORM_PATHS.contact };
const VOLUNTEER_LINK = { label: "Devenir bénévole", href: FORM_PATHS.volunteer };

/**
 * The default header and footer point at sections of a home page that does not exist yet (`#tarifs`, `#adherer`):
 * from a form those links would do nothing. Until the navigation comes from the CMS (Task 5.2), these pages show the
 * forms the site offers.
 */
function formChrome(tenant: TenantSlug): SiteChromeContent {
  const chrome = SITE_CHROME[tenant];
  const links = siteOffersForm(tenant, "volunteer")
    ? [CONTACT_LINK, VOLUNTEER_LINK]
    : [CONTACT_LINK];
  return {
    ...chrome,
    items: links,
    cta: null,
    footer: { ...chrome.footer, columns: [{ title: "Nous écrire", links }] },
  };
}

/** The frame of a public form page (Task 5.4): the site's header and footer, a narrow column, a title, an intro. */
export function FormPage({
  tenant,
  title,
  intro,
  children,
}: Readonly<{ tenant: TenantSlug; title: string; intro: string; children: ReactNode }>) {
  return (
    <SiteLayout tenant={tenant} chrome={formChrome(tenant)}>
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
