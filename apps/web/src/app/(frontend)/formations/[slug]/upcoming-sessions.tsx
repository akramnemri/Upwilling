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

import { normalizeError } from "../../../../lib/errors";
import { getLogger } from "../../../../lib/logger";
import { getPayloadClient } from "../../../../lib/payload-client";
import {
  formatSessionDates,
  newCompanyOrderHref,
  RESERVATIONS_PATH,
} from "../../../../modules/catalog";
import {
  findUpcomingSessions,
  SeatForm,
  type SessionCard,
} from "../../../../modules/catalog/server";
import { FEATURE_COPY, type TenantSlug } from "../../../../modules/core";
import { ACCOUNT_PATHS, currentUser, getSiteFeatures } from "../../../../modules/core/server";

/**
 * The training's next sessions (Task 6.2; AC-05), read fresh on each visit. The rest of the page comes from the cache
 * and must survive a database outage (01_ARCHITECTURE.md §10), so a failure here only replaces this block.
 */
export async function UpcomingSessions({
  tenant,
  trainingSlug,
  hasPrice,
}: Readonly<{
  tenant: TenantSlug;
  trainingSlug: string;
  /** « Sur devis » is never ordered online. */
  hasPrice: boolean;
}>) {
  const data = await load(tenant, trainingSlug, hasPrice);
  return (
    <Stack as="section" gap="4">
      <Heading level={2}>Prochaines sessions</Heading>
      {data === null ? (
        <Alert tone="warning">
          Les sessions ne peuvent pas être affichées pour le moment. Merci de réessayer plus tard.
        </Alert>
      ) : (
        <SessionList {...data} />
      )}
    </Stack>
  );
}

type SessionListData = Readonly<{
  sessions: readonly SessionCard[];
  loggedIn: boolean;
  bookingOpen: boolean;
  /** Companies may order and pay online (Task 7.1). */
  ordersOpen: boolean;
}>;

async function load(
  tenant: TenantSlug,
  trainingSlug: string,
  hasPrice: boolean,
): Promise<SessionListData | null> {
  try {
    const [sessions, user, features] = await Promise.all([
      findUpcomingSessions(tenant, trainingSlug),
      getPayloadClient().then(currentUser),
      getSiteFeatures(tenant),
    ]);
    return {
      sessions,
      loggedIn: user !== null,
      bookingOpen: features.seatBooking,
      ordersOpen: features.companyOrders && hasPrice,
    };
  } catch (error) {
    getLogger().error(
      { operation: "catalog.upcomingSessions", err: normalizeError(error) },
      "sessions not shown",
    );
    return null;
  }
}

function SessionList({ sessions, loggedIn, bookingOpen, ordersOpen }: SessionListData) {
  if (sessions.length === 0) {
    return <Text tone="muted">Aucune session n’est programmée pour le moment.</Text>;
  }
  return (
    <>
      {!bookingOpen && <Alert tone="info">{FEATURE_COPY.seatBooking.offMessage}</Alert>}
      {(bookingOpen || ordersOpen) && !loggedIn && (
        <Text>
          Pour réserver{ordersOpen ? " ou commander pour votre entreprise" : ""},{" "}
          <Link href={ACCOUNT_PATHS.login}>connectez-vous</Link> ou{" "}
          <Link href={ACCOUNT_PATHS.signUp}>créez un compte</Link>.
        </Text>
      )}
      {bookingOpen && loggedIn && (
        <Text>
          Vos places et vos listes d’attente sont dans{" "}
          <Link href={RESERVATIONS_PATH}>Mes réservations</Link>.
        </Text>
      )}
      <ul className="flex flex-col gap-4">
        {sessions.map((session) => (
          <li key={session.id}>
            <SessionItem
              session={session}
              canReserve={bookingOpen && loggedIn}
              canOrder={ordersOpen && loggedIn}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function SessionItem({
  session,
  canReserve,
  canOrder,
}: Readonly<{ session: SessionCard; canReserve: boolean; canOrder: boolean }>) {
  const dates = formatSessionDates(session.startsAt, session.endsAt);
  const full = session.seatsLeft === 0;
  return (
    <Card as="div">
      <CardBody>
        <Stack gap="3" align="start">
          <Heading level={3} size="lg">
            Session {dates}
          </Heading>
          <Text>Lieu : {session.location}</Text>
          <Badge>{full ? "Complet, liste d’attente ouverte" : seatsLeftLabel(session)}</Badge>
          {canReserve && (
            <SeatForm kind={full ? "joinWaitlist" : "reserve"} id={session.id} about={dates} />
          )}
          {canOrder && !full && (
            <Link href={newCompanyOrderHref(session.id)}>
              Commander pour mon entreprise
              <span className="sr-only"> : {dates}</span>
            </Link>
          )}
        </Stack>
      </CardBody>
    </Card>
  );
}

function seatsLeftLabel({ seatsLeft }: SessionCard): string {
  return seatsLeft === 1 ? "1 place disponible" : `${seatsLeft} places disponibles`;
}
