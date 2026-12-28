import { Alert, Card, CardBody, Heading, Link, Stack, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";

import { getPayloadClient } from "../../../lib/payload-client";
import { buildRouteMetadata } from "../../../modules/content";
import { requestedSite } from "../../../modules/content/server";
import { FEATURE_COPY } from "../../../modules/core";
import {
  ACCOUNT_PATHS,
  currentUser,
  findTenantId,
  getSiteFeatures,
} from "../../../modules/core/server";
import {
  formatDuration,
  formatEuros,
  formatLastDay,
  JOIN_PATH,
  MEMBERSHIP_SITE,
  OWN_MEMBERSHIP_PATH,
  PAYMENT_PARAM,
  RENEWAL_WINDOW_DAYS,
} from "../../../modules/membership";
import {
  findMembershipOverview,
  findOpenPlans,
  JoinForm,
  mayOpenPayments,
  requireMembershipSite,
  type MembershipOverview,
  type OpenPlan,
} from "../../../modules/membership/server";
import { FormPage } from "../form-page";

const TITLE = "Adhérer à l’association";

// What it shows depends on who is logged in, and amounts are never served from a cache.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const site = await requestedSite();
  return site?.target.tenant === MEMBERSHIP_SITE
    ? buildRouteMetadata(site, { title: TITLE, path: JOIN_PATH })
    : {};
}

/** Membership plans and joining (CB-02, Task 5.5): Career Boost only, 404 on the academy's site. */
export default async function JoinPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  const tenant = await requireMembershipSite();
  const [features, tenantId, payload] = await Promise.all([
    getSiteFeatures(tenant),
    findTenantId(tenant),
    getPayloadClient(),
  ]);
  const isOpen = features.membership && (await mayOpenPayments(payload, tenantId));
  const abandoned = (await searchParams)[PAYMENT_PARAM] === "abandonne";
  return (
    <FormPage
      tenant={tenant}
      title={TITLE}
      intro="Devenez membre de Career Boost et soutenez ses actions."
    >
      {isOpen ? (
        <OpenJoining tenantId={tenantId} abandoned={abandoned} />
      ) : (
        <Alert tone="info" title="Adhésions fermées">
          {FEATURE_COPY.membership.offMessage}
        </Alert>
      )}
    </FormPage>
  );
}

async function OpenJoining({
  tenantId,
  abandoned,
}: Readonly<{ tenantId: number; abandoned: boolean }>) {
  const payload = await getPayloadClient();
  const [plans, user] = await Promise.all([findOpenPlans(payload, tenantId), currentUser(payload)]);
  if (plans.length === 0) {
    return <Text>Aucune formule d’adhésion n’est proposée pour le moment.</Text>;
  }
  if (user === null) {
    return (
      <>
        <Text>
          Pour adhérer, <Link href={ACCOUNT_PATHS.login}>connectez-vous</Link> ou{" "}
          <Link href={ACCOUNT_PATHS.signUp}>créez un compte</Link>.
        </Text>
        <PlanList plans={plans} />
      </>
    );
  }
  const overview = await findMembershipOverview(payload, tenantId, user);
  const { canJoin, memberUntil, pending } = overview;
  return (
    <>
      <Situation overview={overview} abandoned={abandoned} />
      {canJoin && (
        <JoinForm
          plans={plans}
          defaultPlanId={pending?.planId ?? null}
          defaultName={pending?.payerName ?? user.name ?? ""}
          renewal={memberUntil !== null}
        />
      )}
    </>
  );
}

function Situation({
  overview: { canJoin, memberUntil, pending },
  abandoned,
}: Readonly<{ overview: MembershipOverview; abandoned: boolean }>) {
  const details = <Link href={OWN_MEMBERSHIP_PATH}>Voir mon adhésion</Link>;
  if (pending?.processing === true) {
    return (
      <Alert tone="info" title="Paiement en cours">
        Votre paiement est en cours de traitement, ce qui peut prendre plusieurs jours. Ne payez pas
        une seconde fois. {details}
      </Alert>
    );
  }
  return (
    <>
      {memberUntil !== null && (
        <Alert tone="success" title="Vous êtes membre">
          Votre adhésion est valable jusqu’au {formatLastDay(memberUntil)} inclus.{" "}
          {canJoin
            ? "Vous pouvez la renouveler dès maintenant : la nouvelle période commencera à la suite."
            : `Vous pourrez la renouveler ${RENEWAL_WINDOW_DAYS} jours avant cette date.`}{" "}
          {details}
        </Alert>
      )}
      {canJoin && pending !== null && (
        <Alert tone="info" title={abandoned ? "Paiement non terminé" : "Paiement en attente"}>
          Votre demande n’est pas encore payée. Si vous venez de payer, patientez une minute puis
          rechargez la page. Sinon, validez de nouveau pour reprendre le paiement, ou choisissez une
          autre formule.
        </Alert>
      )}
    </>
  );
}

function PlanList({ plans }: Readonly<{ plans: readonly OpenPlan[] }>) {
  return (
    <ul className="flex flex-col gap-4">
      {plans.map((plan) => (
        <li key={plan.id}>
          <Card as="div">
            <CardBody>
              <Stack gap="2">
                <Heading level={2} size="xl">
                  {plan.name}
                </Heading>
                <Text>
                  {formatEuros(plan.amountCents)} pour {formatDuration(plan.durationMonths)}
                </Text>
                {plan.description !== null && <Text tone="muted">{plan.description}</Text>}
              </Stack>
            </CardBody>
          </Card>
        </li>
      ))}
    </ul>
  );
}
