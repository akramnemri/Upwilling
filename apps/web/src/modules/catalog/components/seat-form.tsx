"use client";

import { Alert, Stack, SubmitButton } from "@upwilling/design-system/react";
import { useActionState } from "react";

import {
  cancelReservationAction,
  reserveSeatAction,
  type SeatActionState,
} from "../server/actions";

const COPY = {
  reserve: {
    action: reserveSeatAction,
    field: "session",
    label: "Réserver une place",
    pending: "Réservation en cours",
  },
  joinWaitlist: {
    action: reserveSeatAction,
    field: "session",
    label: "Rejoindre la liste d’attente",
    pending: "Inscription en cours",
  },
  cancel: {
    action: cancelReservationAction,
    field: "reservation",
    label: "Annuler ma réservation",
    pending: "Annulation en cours",
  },
} as const;

/** One button (Task 6.2). `about` tells screen readers which session it acts on when the page lists several. */
export function SeatForm({
  kind,
  id,
  about,
}: Readonly<{ kind: keyof typeof COPY; id: number; about: string }>) {
  const { action, field, label, pending } = COPY[kind];
  const [state, formAction] = useActionState<SeatActionState, FormData>(action, { status: "idle" });
  return (
    <form action={formAction}>
      <Stack gap="3" align="start">
        {state.status === "error" && (
          <Alert tone="danger" role="alert">
            {state.message}
          </Alert>
        )}
        <input type="hidden" name={field} value={id} />
        <SubmitButton variant={kind === "reserve" ? "primary" : "secondary"} pendingLabel={pending}>
          {label}
          <span className="sr-only"> : {about}</span>
        </SubmitButton>
      </Stack>
    </form>
  );
}
