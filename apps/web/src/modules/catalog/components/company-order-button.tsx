"use client";

import { Alert, Stack, SubmitButton } from "@upwilling/design-system/react";
import { useActionState } from "react";

import {
  cancelCompanyOrderAction,
  resumeCompanyPaymentAction,
  type OrderButtonState,
} from "../server/company-order-actions";

const COPY = {
  pay: {
    action: resumeCompanyPaymentAction,
    label: "Payer cette commande",
    pending: "Ouverture du paiement",
    variant: "primary",
  },
  cancel: {
    action: cancelCompanyOrderAction,
    label: "Annuler cette commande",
    pending: "Annulation en cours",
    variant: "secondary",
  },
} as const;

/** One button of an unpaid order's page (Task 7.1). */
export function CompanyOrderButton({
  kind,
  orderId,
}: Readonly<{ kind: keyof typeof COPY; orderId: number }>) {
  const { action, label, pending, variant } = COPY[kind];
  const [state, formAction] = useActionState<OrderButtonState, FormData>(action, {
    status: "idle",
  });
  return (
    <form action={formAction}>
      <Stack gap="3" align="start">
        {state.status === "error" && (
          <Alert tone="danger" role="alert">
            {state.message}
          </Alert>
        )}
        <input type="hidden" name="order" value={orderId} />
        <SubmitButton variant={variant} pendingLabel={pending}>
          {label}
        </SubmitButton>
      </Stack>
    </form>
  );
}
