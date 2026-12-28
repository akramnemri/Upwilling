import {
  Alert,
  Badge,
  Card,
  CardBody,
  Heading,
  Link,
  Stack,
  Text,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getPayloadClient } from "../../../../lib/payload-client";
import { ACCOUNT_PATHS, currentUser, findTenantId } from "../../../../modules/core/server";
import {
  formatDay,
  formatEuros,
  formatLastDay,
  JOIN_PATH,
  MEMBERSHIP_STATUS_LABELS,
  PAYMENT_PARAM,
  receiptPath,
} from "../../../../modules/membership";
import {
  findMembershipOverview,
  requireMembershipSite,
  type OwnMembership,
} from "../../../../modules/membership/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

// Personal: rendered per request, for the logged-in account only.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mon adhésion", robots: ACCOUNT_ROBOTS };

/** The person's membership and its history (Task 5.5; CB-02, CB-03). Association only. */
export default async function OwnMembershipPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  const tenant = await requireMembershipSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const { memberUntil, canJoin, pending, memberships } = await findMembershipOverview(
    payload,
    await findTenantId(tenant),
    user,
  );
  // Only the webhook confirms a payment: this address, which anybody can type, just chooses the wording.
  const justPaid = (await searchParams)[PAYMENT_PARAM] === "termine";

  return (
    <AccountShell tenant={tenant} title="Mon adhésion">
      {memberUntil !== null && (
        <Alert tone="success" title="Vous êtes membre de Career Boost">
          Votre adhésion est valable jusqu’au {formatLastDay(memberUntil)} inclus.
        </Alert>
      )}
      {pending !== null && <PendingPayment processing={pending.processing} justPaid={justPaid} />}
      {memberships.length === 0 ? (
        <Text>Vous n’avez pas encore d’adhésion.</Text>
      ) : (
        <ul className="flex flex-col gap-4">
          {memberships.map((membership) => (
            <li key={membership.id}>
              <MembershipItem membership={membership} />
            </li>
          ))}
        </ul>
      )}
      {canJoin && !(pending !== null && justPaid) && (
        <Text>
          <Link href={JOIN_PATH}>
            {pending !== null
              ? "Reprendre le paiement"
              : memberUntil === null
                ? "Adhérer à l’association"
                : "Renouveler mon adhésion"}
          </Link>
        </Text>
      )}
    </AccountShell>
  );
}

function PendingPayment({
  processing,
  justPaid,
}: Readonly<{ processing: boolean; justPaid: boolean }>) {
  if (processing) {
    return (
      <Alert tone="info" title="Paiement en cours">
        Votre paiement est en cours de traitement, ce qui peut prendre plusieurs jours. Votre
        adhésion sera active dès qu’il sera accepté.
      </Alert>
    );
  }
  return justPaid ? (
    <Alert tone="info" title="Confirmation en cours">
      Nous attendons la confirmation de votre paiement, en général moins d’une minute. Rechargez
      cette page pour voir le résultat. Ne payez pas une seconde fois.
    </Alert>
  ) : (
    <Alert tone="info" title="Paiement en attente">
      Votre adhésion n’est pas encore payée.
    </Alert>
  );
}

function MembershipItem({ membership }: Readonly<{ membership: OwnMembership }>) {
  const { planName, amountCents, status, startsAt, endsAt, toRefund, receipt } = membership;
  return (
    <Card as="div">
      <CardBody>
        <Stack gap="3" align="start">
          <Heading level={2} size="xl">
            {planName}
          </Heading>
          <Badge>{toRefund ? "À rembourser" : MEMBERSHIP_STATUS_LABELS[status]}</Badge>
          <Text>Montant : {formatEuros(amountCents)}</Text>
          {startsAt !== null && endsAt !== null && (
            <Text>
              Du {formatDay(startsAt)} au {formatLastDay(endsAt)} inclus.
            </Text>
          )}
          {receipt !== null && (
            <Text>
              <Link href={receiptPath(receipt.id)}>Reçu de paiement n° {receipt.number} (PDF)</Link>
            </Text>
          )}
          {toRefund && (
            // PLACEHOLDER — how and when to refund is for the PO to decide.
            <Text>
              Ce paiement a été reçu en plus d’une adhésion déjà active. L’association doit vous le
              rembourser : contactez-la si vous n’avez pas de nouvelles.
            </Text>
          )}
        </Stack>
      </CardBody>
    </Card>
  );
}
