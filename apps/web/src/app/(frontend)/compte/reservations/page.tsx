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
import {
  CATALOG_PATH,
  formatMoment,
  formatSessionDates,
  RESERVATION_STATUS_LABELS,
} from "../../../../modules/catalog";
import {
  findOwnReservations,
  requireCatalogSite,
  SeatForm,
  type OwnReservation,
} from "../../../../modules/catalog/server";
import { ACCOUNT_PATHS, currentUser } from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

// Personal: rendered per request, for the logged-in account only.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mes réservations", robots: ACCOUNT_ROBOTS };

/** The person's seats and waitlist places (Task 6.2; AC-05, AC-06). Academy only, like the sessions. */
export default async function ReservationsPage() {
  const tenant = await requireCatalogSite();
  const user = await currentUser(await getPayloadClient());
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const reservations = await findOwnReservations(user);

  return (
    <AccountShell tenant={tenant} title="Mes réservations">
      {reservations.some(({ expiresAt }) => expiresAt !== null) && (
        // PLACEHOLDER — wording to be written and validated by the PO (Task 6.2); replaced by the payment button in M7.
        <Alert tone="info" title="Paiement (texte provisoire)">
          Le paiement en ligne n’est pas encore ouvert. Votre place est gardée jusqu’à la date
          indiquée.
        </Alert>
      )}
      {reservations.length === 0 ? (
        <Text>Vous n’avez aucune réservation.</Text>
      ) : (
        <ul className="flex flex-col gap-4">
          {reservations.map((reservation) => (
            <li key={reservation.id}>
              <ReservationItem reservation={reservation} />
            </li>
          ))}
        </ul>
      )}
      <Text>
        <Link href={CATALOG_PATH}>Voir les formations</Link>
      </Text>
    </AccountShell>
  );
}

function ReservationItem({ reservation }: Readonly<{ reservation: OwnReservation }>) {
  const { training, status, expiresAt, sessionStatus } = reservation;
  const dates = formatSessionDates(reservation.startsAt, reservation.endsAt);
  const title = training?.title ?? "Formation";
  const cancellable = status === "held" || status === "offered" || status === "waitlisted";
  return (
    <Card as="div">
      <CardBody>
        <Stack gap="3" align="start">
          <Heading level={2} size="xl">
            {training === null ? (
              title
            ) : (
              <Link href={`${CATALOG_PATH}/${training.slug}`}>{training.title}</Link>
            )}
          </Heading>
          <Text>
            Session {dates}. Lieu : {reservation.location}
          </Text>
          <Badge>
            {sessionStatus === "cancelled"
              ? "Session annulée par l’académie"
              : RESERVATION_STATUS_LABELS[status]}
          </Badge>
          {expiresAt !== null && (
            <Text>Place gardée jusqu’au {formatMoment(expiresAt)} (heure de Paris).</Text>
          )}
          {status === "waitlisted" && (
            <Text>
              Les places libérées sont proposées dans l’ordre des demandes. Vous recevrez un e-mail.
            </Text>
          )}
          {cancellable && (
            <SeatForm kind="cancel" id={reservation.id} about={`${title}, ${dates}`} />
          )}
        </Stack>
      </CardBody>
    </Card>
  );
}
