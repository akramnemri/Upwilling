import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { getSiteFeatures, requireSite, turnstileKeys } from "../../../modules/core/server";
import { siteOffersForm } from "../../../modules/forms";
import { FormClosed, VolunteerForm } from "../../../modules/forms/server";
import { FormPage } from "../form-page";

export const metadata: Metadata = { title: "Devenir bénévole" };

/** Volunteer application (CB-07, Task 5.4): Career Boost only, 404 on the academy's site. */
export default async function VolunteerPage() {
  const tenant = await requireSite();
  if (!siteOffersForm(tenant, "volunteer")) {
    notFound();
  }
  const features = await getSiteFeatures(tenant);
  return (
    <FormPage
      tenant={tenant}
      title="Devenir bénévole"
      intro="Vous souhaitez donner un peu de votre temps à l’association ? Présentez-vous en quelques lignes."
    >
      {features.forms ? (
        <VolunteerForm turnstileSiteKey={turnstileKeys(getEnv()).siteKey} />
      ) : (
        <FormClosed />
      )}
    </FormPage>
  );
}
