"use client";

import {
  Alert,
  ChoiceCards,
  Field,
  Input,
  Stack,
  SubmitButton,
  Text,
} from "@upwilling/design-system/react";
import { useActionState, useEffect, useRef } from "react";

import { TURNSTILE_ACTIONS } from "../../core/anti-bot/constants";
import { TurnstileWidget } from "../../core/anti-bot/turnstile-widget";
import {
  type DonationField,
  type DonationValues,
  MAX_DONATION,
  MIN_DONATION,
  OTHER_AMOUNT,
  SUGGESTED_AMOUNTS,
  UNPAID_DONOR_RETENTION_DAYS,
} from "../donations/rules";
import { donateAction, type DonationState } from "../server/donation-actions";

const REQUIRED = "(obligatoire)";
const EMPTY: DonationValues = { amount: "", otherAmount: "", name: "", email: "" };
const FIELDS: readonly (readonly [DonationField, string])[] = [
  ["amount", "Montant"],
  ["otherAmount", "Autre montant"],
  ["name", "Nom et prénom"],
  ["email", "Adresse e-mail"],
];
const fieldId = (name: DonationField): string => `don-${name}`;

/**
 * Amount, name and email, then Stripe's payment page (Task 5.6). Nothing is chosen in advance, and every message comes from
 * the server. After a refusal the focus moves to it.
 */
export function DonationForm({ turnstileSiteKey }: Readonly<{ turnstileSiteKey: string }>) {
  const [state, formAction] = useActionState<DonationState, FormData>(donateAction, {
    status: "idle",
  });
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.status === "error") {
      answer.current?.focus();
    }
  }, [state]);

  const { errors, values, message } =
    state.status === "error"
      ? { message: undefined, ...state }
      : { errors: {}, values: EMPTY, message: undefined };
  const toCorrect = FIELDS.filter(([name]) => errors[name] !== undefined);
  return (
    <form action={formAction} noValidate>
      <Stack gap="6" align="start">
        {state.status === "error" && (
          <div ref={answer} tabIndex={-1} className="w-full focus-visible:outline-hidden">
            <Alert
              tone="danger"
              title={toCorrect.length > 0 ? "Votre don n’a pas commencé : à corriger" : undefined}
              titleLevel={2}
            >
              {message}
              {toCorrect.length > 0 && (
                <ul className="list-disc pl-5">
                  {toCorrect.map(([name, label]) => (
                    <li key={name}>
                      <a
                        href={`#${fieldId(name)}`}
                        className="rounded-sm underline focus-visible:focus-ring"
                      >
                        {label}
                      </a>{" "}
                      : {errors[name]}
                    </li>
                  ))}
                </ul>
              )}
            </Alert>
          </div>
        )}
        <div id={fieldId("amount")} className="w-full">
          <ChoiceCards
            type="radio"
            name="amount"
            legend="Montant de votre don"
            required
            requiredLabel={REQUIRED}
            error={errors.amount}
            defaultValue={values.amount}
            options={[
              ...SUGGESTED_AMOUNTS.map((amount) => ({
                value: String(amount),
                label: `${amount} €`,
              })),
              { value: OTHER_AMOUNT, label: "Autre montant" },
            ]}
          />
        </div>
        <Field
          id={fieldId("otherAmount")}
          label="Autre montant, en euros"
          help={`À remplir seulement si aucun montant proposé ne vous convient. Un nombre entier, de ${MIN_DONATION} à ${MAX_DONATION.toLocaleString("fr-FR")} €.`}
          error={errors.otherAmount}
          className="w-full"
        >
          {(control) => (
            <Input
              name="otherAmount"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={values.otherAmount}
              {...control}
            />
          )}
        </Field>
        <Field
          id={fieldId("name")}
          label="Nom et prénom"
          required
          requiredLabel={REQUIRED}
          error={errors.name}
          className="w-full"
        >
          {(control) => (
            <Input name="name" autoComplete="name" defaultValue={values.name} {...control} />
          )}
        </Field>
        <Field
          id={fieldId("email")}
          label="Adresse e-mail"
          required
          requiredLabel={REQUIRED}
          help="Votre reçu y sera envoyé après le paiement : vérifiez-la bien."
          error={errors.email}
          className="w-full"
        >
          {(control) => (
            <Input
              name="email"
              type="email"
              autoComplete="email"
              defaultValue={values.email}
              {...control}
            />
          )}
        </Field>
        {/* PLACEHOLDER — to be written and validated by the PO and their legal adviser. */}
        <Text size="sm" tone="muted">
          [Texte provisoire, à valider par le PO] Votre nom et votre adresse e-mail servent à
          traiter votre don, à vous envoyer votre reçu et à tenir la comptabilité de l’association.
          Si vous ne payez pas, ils sont effacés après {UNPAID_DONOR_RETENTION_DAYS} jours environ.
          Le paiement se fait sur la page sécurisée de Stripe : nous ne voyons jamais votre carte.
        </Text>
        <TurnstileWidget
          siteKey={turnstileSiteKey}
          action={TURNSTILE_ACTIONS.donation}
          resetSignal={state}
        />
        <SubmitButton pendingLabel="Ouverture du paiement">Continuer vers le paiement</SubmitButton>
      </Stack>
    </form>
  );
}
