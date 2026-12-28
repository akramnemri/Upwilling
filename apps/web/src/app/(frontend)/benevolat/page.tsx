import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { buildRouteMetadata } from "../../../modules/content";
import { requestedSite } from "../../../modules/content/server";
import { getSiteFeatures, requireSite, turnstileKeys } from "../../../modules/core/server";
import { FORM_PATHS, siteOffersForm } from "../../../modules/forms";
import { FormClosed, VolunteerForm } from "../../../modules/forms/server";
import { FormPage } from "../form-page";

const TITLE = "Devenir bénévole";

export async function generateMetadata(): Promise<Metadata> {
  const site = await requestedSite();
  return site === null
    ? {}
    : buildRouteMetadata(site, { title: TITLE, path: FORM_PATHS.volunteer });
}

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
      title={TITLE}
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
