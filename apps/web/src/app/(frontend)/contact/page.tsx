import type { Metadata } from "next";

import { getEnv } from "../../../lib/env";
import { getSiteFeatures, requireSite, turnstileKeys } from "../../../modules/core/server";
import { ContactForm, FormClosed } from "../../../modules/forms/server";
import { FormPage } from "../form-page";

export const metadata: Metadata = { title: "Nous contacter" };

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
      title="Nous contacter"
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
