import { Alert, Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getPayloadClient } from "../../../../../lib/payload-client";
import {
  CATALOG_PATH,
  formatEuros,
  formatSessionDates,
  SESSION_PARAM,
} from "../../../../../modules/catalog";
import {
  CompanyOrderForm,
  companyOrdersOpen,
  findOrderableSession,
  requireCatalogSite,
} from "../../../../../modules/catalog/server";
import { FEATURE_COPY } from "../../../../../modules/core";
import {
  ACCOUNT_PATHS,
  currentSiteFeatures,
  currentUser,
  findTenantId,
} from "../../../../../modules/core/server";
import { inCompanyRequestHref } from "../../../../../modules/forms";
import { ACCOUNT_ROBOTS, AccountShell } from "../../account-shell";

// For the logged-in account, with the seats left now.
export const dynamic = "force-dynamic";

const TITLE = "Commander pour mon entreprise";
export const metadata: Metadata = { title: TITLE, robots: ACCOUNT_ROBOTS };

/** A company orders seats in a session (Task 7.1; AC-03). Academy only. */
export default async function NewCompanyOrderPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  const tenant = await requireCatalogSite();
  const payload = await getPayloadClient();
  if ((await currentUser(payload)) === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const sessionId = (await searchParams)[SESSION_PARAM];
  if (typeof sessionId !== "string" || !/^[1-9]\d{0,8}$/.test(sessionId)) {
    notFound();
  }
  const site = { tenant, tenantId: await findTenantId(tenant) };
  const [session, features] = await Promise.all([
    findOrderableSession(payload, site, Number(sessionId)),
    currentSiteFeatures(tenant),
  ]);
  if (session === null) {
    notFound();
  }
  const { trainingTitle, trainingSlug, seatsLeft, price } = session;
  const quote = <Link href={inCompanyRequestHref(trainingSlug)}>Demander un devis</Link>;
  const isOpen = features.companyOrders && (await companyOrdersOpen(payload, site));

  return (
    <AccountShell tenant={tenant} title={TITLE}>
      <Text>
        <Link href={`${CATALOG_PATH}/${trainingSlug}`}>{trainingTitle}</Link>
        {", "}
        session {formatSessionDates(session.startsAt, session.endsAt)}. Lieu : {session.location}.
      </Text>
      {!isOpen ? (
        <Alert tone="info" title="Commandes fermées">
          {FEATURE_COPY.companyOrders.offMessage} {quote}
        </Alert>
      ) : price === null ? (
        <Alert tone="info">Cette formation ne peut pas être commandée en ligne. {quote}</Alert>
      ) : seatsLeft === 0 ? (
        <Alert tone="info">Cette session est complète. {quote}</Alert>
      ) : (
        <>
          <Text>
            {formatEuros(price.unitPriceCents)} par personne ({price.vatNote}).{" "}
            {seatsLeft === 1 ? "Il reste 1 place." : `Il reste ${String(seatsLeft)} places.`}
          </Text>
          <Text>
            Cette commande est réservée aux entreprises. Vous financez vous-même votre formation ?{" "}
            <Link href="/contact">Contactez-nous</Link>.
          </Text>
          <CompanyOrderForm
            sessionId={session.sessionId}
            unitPriceCents={price.unitPriceCents}
            vatNote={price.vatNote}
            seatsLeft={seatsLeft}
          />
        </>
      )}
    </AccountShell>
  );
}
