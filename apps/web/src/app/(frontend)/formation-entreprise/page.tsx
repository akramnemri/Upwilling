import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { getTrainingChoices } from "../../../modules/catalog/server";
import { buildRouteMetadata } from "../../../modules/content";
import { requestedSite } from "../../../modules/content/server";
import { getSiteFeatures, requireSite, turnstileKeys } from "../../../modules/core/server";
import { FORM_PATHS, siteOffersForm, TRAINING_PARAM } from "../../../modules/forms";
import { FormClosed, InCompanyRequestForm } from "../../../modules/forms/server";
import { FormPage } from "../form-page";

const TITLE = "Former vos équipes";

/** One address for search engines, whichever training the link preselects. */
export async function generateMetadata(): Promise<Metadata> {
  const site = await requestedSite();
  return site === null
    ? {}
    : buildRouteMetadata(site, { title: TITLE, path: FORM_PATHS.inCompanyRequest });
}

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>;

/** In-company training request (Task 6.3, AC-07): the academy only, 404 on the association's site. */
export default async function InCompanyRequestPage({ searchParams }: Props) {
  const tenant = await requireSite();
  if (!siteOffersForm(tenant, "inCompanyRequest")) {
    notFound();
  }
  const [features, trainings, params] = await Promise.all([
    getSiteFeatures(tenant),
    getTrainingChoices(tenant),
    searchParams,
  ]);
  // An unknown address selects nothing: the visitor chooses from the list.
  const chosen = trainings.find((training) => training.slug === params[TRAINING_PARAM]);
  return (
    <FormPage
      tenant={tenant}
      title={TITLE}
      intro="Nous organisons nos formations pour votre entreprise, aux dates qui vous conviennent. Décrivez votre besoin, nous vous répondrons avec un devis."
    >
      {features.forms ? (
        <InCompanyRequestForm
          turnstileSiteKey={turnstileKeys(getEnv()).siteKey}
          trainings={trainings}
          selected={chosen?.slug ?? ""}
        />
      ) : (
        <FormClosed />
      )}
    </FormPage>
  );
}
