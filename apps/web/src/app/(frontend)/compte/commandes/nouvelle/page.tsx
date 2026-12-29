import { Alert, Link, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";

import { getPayloadClient } from "../../../../../lib/payload-client";
import {
  CATALOG_PATH,
  formatEuros,
  formatSessionDates,
  SESSION_PARAM,
  type GroupRate,
} from "../../../../../modules/catalog";
import {
  CompanyOrderForm,
  companyOrdersOpen,
  countOrderFormOpened,
  findOrderableSession,
  findTransferSchedule,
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

/** « −10 % dès 3 personnes, −20 % dès 10 personnes » */
const formatGroupRates = (rates: readonly GroupRate[]): string =>
  rates
    .toSorted((a, b) => a.minSeats - b.minSeats)
    .map(({ minSeats, percent }) => `−${String(percent)} % dès ${String(minSeats)} personnes`)
    .join(", ");

/** A company orders seats in a session (Task 7.1; AC-03). Academy only. */
export default async function NewCompanyOrderPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  const tenant = await requireCatalogSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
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
  const { trainingTitle, trainingSlug, seatsLeft, pricing } = session;
  const quote = <Link href={inCompanyRequestHref(trainingSlug)}>Demander un devis</Link>;
  const isOpen = features.companyOrders && (await companyOrdersOpen(payload, site));
  const transfer =
    isOpen && features.bankTransfers
      ? await findTransferSchedule(payload, site, session.startsAt)
      : null;
  const showsForm = isOpen && pricing !== null && seatsLeft > 0;
  if (showsForm && features.audienceMeasurement) {
    // After the answer (Task 7.5): counting never makes the buyer wait. A link's prefetch does not run this page: no loading.tsx.
    const userAgent = (await headers()).get("user-agent");
    after(() =>
      countOrderFormOpened(payload, {
        userId: user.id,
        sessionId: session.sessionId,
        trainingId: session.trainingId,
        userAgent,
      }),
    );
  }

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
      ) : pricing === null ? (
        <Alert tone="info">Cette formation ne peut pas être commandée en ligne. {quote}</Alert>
      ) : seatsLeft === 0 ? (
        <Alert tone="info">Cette session est complète. {quote}</Alert>
      ) : (
        <>
          <Text>
            {formatEuros(pricing.listUnitPriceCents)} par personne ({pricing.vatNote}).{" "}
            {seatsLeft === 1 ? "Il reste 1 place." : `Il reste ${String(seatsLeft)} places.`}
          </Text>
          {pricing.groupRates.length > 0 && (
            <Text>Tarif groupe : {formatGroupRates(pricing.groupRates)}.</Text>
          )}
          <Text>
            Cette commande est réservée aux entreprises. Vous financez vous-même votre formation ?{" "}
            <Link href="/contact">Contactez-nous</Link>.
          </Text>
          <CompanyOrderForm
            sessionId={session.sessionId}
            pricing={pricing}
            seatsLeft={seatsLeft}
            transfer={transfer}
          />
        </>
      )}
    </AccountShell>
  );
}
