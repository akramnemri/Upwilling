"use client";

import {
  Alert,
  Checkbox,
  ChoiceCards,
  Field,
  Input,
  Stack,
  SubmitButton,
  Text,
} from "@upwilling/design-system/react";
import { useActionState, useEffect, useRef } from "react";

import { formatDuration, formatEuros } from "../definitions";
import { joinAction, type JoinState } from "../server/actions";
import type { OpenPlan } from "../services/overview";

const REQUIRED = "(obligatoire)";

/** Choice of a plan, then Stripe's payment page (Task 5.5). After a refusal the focus moves to the message. */
export function JoinForm({
  plans,
  defaultPlanId,
  defaultName,
  renewal,
}: Readonly<{
  plans: readonly OpenPlan[];
  defaultPlanId: number | null;
  defaultName: string;
  renewal: boolean;
}>) {
  const [state, formAction] = useActionState<JoinState, FormData>(joinAction, { status: "idle" });
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status === "error") {
      answer.current?.focus();
    }
  }, [state]);

  const values =
    state.status === "error"
      ? state.values
      : { plan: String(defaultPlanId ?? ""), name: defaultName, adult: false };
  return (
    <form action={formAction}>
      <Stack gap="6" align="start">
        {state.status === "error" && (
          <div ref={answer} tabIndex={-1} className="w-full focus-visible:outline-hidden">
            <Alert tone="danger">{state.message}</Alert>
          </div>
        )}
        <ChoiceCards
          type="radio"
          name="plan"
          legend="Votre formule"
          required
          requiredLabel={REQUIRED}
          defaultValue={values.plan}
          className="w-full"
          options={plans.map((plan) => ({
            value: String(plan.id),
            label: `${plan.name} : ${formatEuros(plan.amountCents)}`,
            description: `${formatDuration(plan.durationMonths)}${plan.description === null ? "" : `. ${plan.description}`}`,
          }))}
        />
        <Field
          id="adhesion-nom"
          label="Nom et prénom"
          required
          requiredLabel={REQUIRED}
          help="Ils figureront sur votre reçu."
          className="w-full"
        >
          {(control) => (
            <Input
              name="name"
              autoComplete="name"
              maxLength={200}
              defaultValue={values.name}
              {...control}
            />
          )}
        </Field>
        <Checkbox
          name="adult"
          required
          defaultChecked={values.adult}
          label={`Je déclare avoir 18 ans ou plus ${REQUIRED}`}
        />
        {/* PLACEHOLDER — to be written and validated by the PO and their legal adviser. */}
        <Text size="sm" tone="muted">
          [Texte provisoire, à valider par le PO] Votre nom, votre adresse e-mail et votre paiement
          servent à gérer votre adhésion et la comptabilité de l’association. Le paiement se fait
          sur la page sécurisée de Stripe : nous ne voyons jamais votre carte. L’adhésion n’est pas
          renouvelée automatiquement.
        </Text>
        <SubmitButton pendingLabel="Ouverture du paiement">
          {renewal ? "Renouveler et payer" : "Adhérer et payer"}
        </SubmitButton>
      </Stack>
    </form>
  );
}
