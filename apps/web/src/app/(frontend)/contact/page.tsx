import { Link, Stack, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { getEnv } from "../../../lib/env";
import { buildRouteMetadata } from "../../../modules/content";
import { requestedSite } from "../../../modules/content/server";
import { getSiteFeatures, requireSite, turnstileKeys } from "../../../modules/core/server";
import { FORM_PATHS, siteOffersForm } from "../../../modules/forms";
import { ContactForm, FormClosed, getAppointmentUrl } from "../../../modules/forms/server";
import { FormPage } from "../form-page";

const TITLE = "Nous contacter";

export async function generateMetadata(): Promise<Metadata> {
  const site = await requestedSite();
  return site === null ? {} : buildRouteMetadata(site, { title: TITLE, path: FORM_PATHS.contact });
}

/**
 * Contact page of both sites (Task 5.4), with the academy's other ways in (Task 6.3, AC-17). Rendered per
 * request (the Host header); no `force-dynamic`, which would switch off the data cache that holds the site's kill
 * switches (Task 3.5c).
 */
export default async function ContactPage() {
  const tenant = await requireSite();
  const [features, appointmentUrl] = await Promise.all([
    getSiteFeatures(tenant),
    getAppointmentUrl(tenant),
  ]);
  return (
    <FormPage
      tenant={tenant}
      title={TITLE}
      intro="Une question, une demande ? Écrivez-nous, nous vous répondrons par e-mail."
    >
      {siteOffersForm(tenant, "inCompanyRequest") && (
        <Stack gap="2">
          {appointmentUrl !== null && (
            <Text>
              Vous préférez en parler ? <Link href={appointmentUrl}>Prendre rendez-vous</Link>
            </Text>
          )}
          <Text>
            Vous souhaitez former vos équipes ?{" "}
            <Link href={FORM_PATHS.inCompanyRequest}>Demander un devis pour votre entreprise</Link>
          </Text>
        </Stack>
      )}
      {features.forms ? (
        <ContactForm turnstileSiteKey={turnstileKeys(getEnv()).siteKey} />
      ) : (
        <FormClosed />
      )}
    </FormPage>
  );
}
