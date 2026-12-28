import type { TaskConfig } from "payload";

import { getEnv } from "../../../lib/env";
import { siteUrl } from "../../core/payload";
import { sendSiteEmail } from "../../notifications";
import { CATALOG_SITE } from "../definitions";
import { RESERVATIONS_PATH, type ReservationStatus } from "../sessions/definitions";
import { SEAT_MESSAGES, SEAT_NOTIFICATION_TASK, type SeatMessage } from "./queue-seat-notification";
import { seatEmail } from "./seat-emails";

/** The state each message is about. If the reservation has moved on before the email left, the email is dropped. */
const ABOUT: Readonly<Record<SeatMessage, ReservationStatus>> = {
  held: "held",
  waitlisted: "waitlisted",
  offered: "offered",
  expired: "expired",
  sessionCancelled: "released",
};

/**
 * Tells a participant what happened to their reservation (Task 6.2). Worker only, retried like `sendEmail`. It runs as
 * the system: no user is acting, and the only input is the number of a reservation our own service queued.
 */
export const seatNotificationTask: TaskConfig<"seatNotification"> = {
  slug: SEAT_NOTIFICATION_TASK,
  label: "Prévenir d’un changement de réservation",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [
    { name: "reservationId", type: "number", required: true },
    {
      name: "message",
      type: "select",
      required: true,
      options: SEAT_MESSAGES.map((value) => ({ value, label: value })),
    },
  ],
  outputSchema: [{ name: "sent", type: "checkbox", required: true }],
  handler: async ({ input, req }) => {
    const reservation = await req.payload.findByID({
      collection: "seat-reservations",
      id: input.reservationId,
      // The session and its training, and the participant's address.
      depth: 2,
      disableErrors: true,
      overrideAccess: true,
      req,
    });
    const participant = reservation?.participant;
    const session = reservation?.session;
    if (
      reservation?.status !== ABOUT[input.message] ||
      // Their account was deleted: nobody to tell.
      typeof participant !== "object" ||
      participant === null ||
      typeof session !== "object" ||
      typeof session.training !== "object"
    ) {
      return { output: { sent: false } };
    }
    const { training, startsAt, endsAt, location } = session;
    const { expiresAt } = reservation;
    await sendSiteEmail(req.payload, {
      site: CATALOG_SITE,
      to: participant.email,
      content: (siteName) =>
        seatEmail(input.message, {
          siteName,
          training: training.title,
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
          location,
          expiresAt: typeof expiresAt === "string" ? new Date(expiresAt) : null,
          url: `${siteUrl(CATALOG_SITE, getEnv())}${RESERVATIONS_PATH}`,
        }),
    });
    return { output: { sent: true } };
  },
};
