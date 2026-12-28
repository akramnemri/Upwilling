import type { Metadata } from "next";

import { getEnv } from "../../../lib/env";
import { buildRouteMetadata } from "../../../modules/content";
import { requestedSite } from "../../../modules/content/server";
import { getSiteFeatures, requireSite, turnstileKeys } from "../../../modules/core/server";
import { FORM_PATHS } from "../../../modules/forms";
import { ContactForm, FormClosed } from "../../../modules/forms/server";
import { FormPage } from "../form-page";

const TITLE = "Nous contacter";

export async function generateMetadata(): Promise<Metadata> {
  const site = await requestedSite();
  return site === null ? {} : buildRouteMetadata(site, { title: TITLE, path: FORM_PATHS.contact });
}

/**
 * Contact page of both sites (Task 5.4). Rendered per request (the Host header); no `force-dynamic`, which would
 * switch off the data cache that holds the site's kill switches (Task 3.5c).
 */
export default async function ContactPage() {
  const tenant = await requireSite();
  const features = await getSiteFeatures(tenant);
  return (
    <FormPage
      tenant={tenant}
      title={TITLE}
      intro="Une question, une demande ? Écrivez-nous, nous vous répondrons par e-mail."
    >
      {features.forms ? (
        <ContactForm turnstileSiteKey={turnstileKeys(getEnv()).siteKey} />
      ) : (
        <FormClosed />
      )}
    </FormPage>
  );
}
