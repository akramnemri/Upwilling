"use server";

import { redirect } from "next/navigation";

import { GENERIC_ERROR_MESSAGE, normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { FEATURE_COPY } from "../../core";
import {
  ACCOUNT_PATHS,
  currentSiteFeatures,
  currentUser,
  overLimit,
  RATE_LIMITED_MESSAGE,
  RATE_LIMITS,
} from "../../core/server";
import { requireCatalogSite } from "../services/catalog-site";
import { cancelOwnReservation, reserveSessionSeat } from "../services/seats";
import { RESERVATIONS_PATH } from "../sessions/definitions";

/**
 * Server actions of the sessions (Task 6.2). Thin: the site comes from the Host header, the person from their session
 * cookie, and only the session's or reservation's number from the form. Next.js refuses an action whose Origin does not
 * match the host (CSRF).
 */
export type SeatActionState = { status: "idle" } | { status: "error"; message: string };

const refused = (message: string): SeatActionState => ({ status: "error", message });

/** Database ids are positive 32-bit integers; anything else in the form is not one of ours. */
function readId(formData: FormData, name: string): number | null {
  const value = formData.get(name);
  const id = typeof value === "string" && /^\d{1,10}$/.test(value) ? Number(value) : 0;
  return id > 0 && id <= 2_147_483_647 ? id : null;
}

function logFailure(operation: string, error: unknown): void {
  getLogger().error({ operation, err: normalizeError(error) }, "seat action failed");
}

const CLOSED_MESSAGE = "Cette session n’est plus ouverte aux réservations.";

export async function reserveSeatAction(
  _previous: SeatActionState,
  formData: FormData,
): Promise<SeatActionState> {
  const site = await requireCatalogSite();
  let destination: string = RESERVATIONS_PATH;
  try {
    const payload = await getPayloadClient();
    const user = await currentUser(payload);
    if (user === null) {
      destination = ACCOUNT_PATHS.login;
    } else {
      if (await overLimit(RATE_LIMITS.seatReservation)) {
        return refused(RATE_LIMITED_MESSAGE);
      }
      // Kill switch, read from the database: off means off at once.
      if (!(await currentSiteFeatures(site)).seatBooking) {
        return refused(FEATURE_COPY.seatBooking.offMessage);
      }
      const sessionId = readId(formData, "session");
      const result = sessionId === null ? null : await reserveSessionSeat(payload, user, sessionId);
      if (result === null || !result.ok) {
        return refused(CLOSED_MESSAGE);
      }
      getLogger().info(
        {
          operation: "catalog.reserveSeat",
          sessionId,
          status: result.status,
          alreadyReserved: result.alreadyReserved,
        },
        "seat reservation handled",
      );
    }
  } catch (error) {
    logFailure("catalog.reserveSeat", error);
    return refused(GENERIC_ERROR_MESSAGE);
  }
  // Outside the try: redirect() works by throwing. The page says whether it is a seat or the waitlist.
  redirect(destination);
}

export async function cancelReservationAction(
  _previous: SeatActionState,
  formData: FormData,
): Promise<SeatActionState> {
  await requireCatalogSite();
  let destination: string = RESERVATIONS_PATH;
  try {
    const payload = await getPayloadClient();
    const user = await currentUser(payload);
    if (user === null) {
      destination = ACCOUNT_PATHS.login;
    } else {
      const reservationId = readId(formData, "reservation");
      const result =
        reservationId === null ? null : await cancelOwnReservation(payload, user, reservationId);
      if (result === null || !result.ok) {
        return refused(
          result?.reason === "confirmed"
            ? "Cette place est confirmée : contactez l’académie pour l’annuler."
            : "Cette réservation est introuvable.",
        );
      }
    }
  } catch (error) {
    logFailure("catalog.cancelReservation", error);
    return refused(GENERIC_ERROR_MESSAGE);
  }
  redirect(destination);
}
