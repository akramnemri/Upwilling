"use client";

import { Alert, Field, Input, Stack, SubmitButton, Text } from "@upwilling/design-system/react";
import { type ReactNode, useActionState, useEffect, useRef } from "react";

import { TurnstileWidget } from "../../core/anti-bot/turnstile-widget";
import { SUBMISSION_RETENTION_MONTHS } from "../definitions";
import type { FormState, FormValues } from "../server/actions";
import type { FieldErrors, FieldName } from "../validation";

export const REQUIRED = "(obligatoire)";

const EMPTY: FormValues = {
  name: "",
  email: "",
  phone: "",
  subject: "",
  interests: [],
  availability: "",
  company: "",
  participants: "",
  training: "",
  message: "",
};

/** Id of a field (or of its group), the target of the links in the error summary. */
export const fieldId = (name: FieldName): string => `champ-${name}`;

interface PublicFormProps {
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
  turnstile: { siteKey: string; action: string };
  /** How the error summary names each field, in the order of the form. */
  fieldLabels: readonly (readonly [FieldName, string])[];
  submitLabel: string;
  sentTitle: string;
  sentMessage: string;
  /** What the form already holds when it opens. */
  initialValues?: Partial<FormValues>;
  /** The fields after name and email. */
  children: (values: FormValues, errors: FieldErrors) => ReactNode;
}

/**
 * The frame shared by the public forms (Tasks 5.4, 6.3): name and email, the form's own fields, the privacy notice, the
 * anti-bot check, then the answer. After each answer the focus moves to it, so a keyboard or screen reader user
 * lands on the confirmation or on the list of fields to correct.
 */
export function PublicForm({
  action,
  turnstile,
  fieldLabels,
  submitLabel,
  sentTitle,
  sentMessage,
  initialValues,
  children,
}: Readonly<PublicFormProps>) {
  const [state, formAction] = useActionState<FormState, FormData>(action, { status: "idle" });
  const answer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status !== "idle") {
      answer.current?.focus();
    }
  }, [state]);

  if (state.status === "sent") {
    return (
      <div ref={answer} tabIndex={-1} className="focus-visible:outline-hidden">
        <Alert tone="success" title={sentTitle} titleLevel={2}>
          {sentMessage}
        </Alert>
      </div>
    );
  }

  const errors = state.status === "error" ? state.errors : {};
  const values = state.status === "error" ? state.values : { ...EMPTY, ...initialValues };
  const toCorrect = fieldLabels.filter(([name]) => errors[name] !== undefined);

  return (
    <form action={formAction} noValidate>
      <Stack gap="6" align="start">
        {state.status === "error" && (
          <div ref={answer} tabIndex={-1} className="w-full focus-visible:outline-hidden">
            <Alert
              tone="danger"
              title={
                toCorrect.length > 0 ? "Votre message n’a pas été envoyé : à corriger" : undefined
              }
              titleLevel={2}
            >
              {state.message}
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
        <Field
          id={fieldId("name")}
          label="Nom"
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
          help="Pour vous répondre."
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
        {children(values, errors)}
        <PrivacyNotice />
        <TurnstileWidget
          siteKey={turnstile.siteKey}
          action={turnstile.action}
          resetSignal={state}
        />
        <SubmitButton pendingLabel="Envoi en cours">{submitLabel}</SubmitButton>
      </Stack>
    </form>
  );
}

/** PLACEHOLDER: the PO and their legal adviser write the final text (docs/modules/forms.md). */
function PrivacyNotice() {
  return (
    <Text size="sm" tone="muted">
      [Texte provisoire, à valider par le PO] Ces informations servent uniquement à traiter votre
      demande. Elles sont lues par l’équipe de ce site et supprimées au plus tard{" "}
      {SUBMISSION_RETENTION_MONTHS} mois après leur réception.
    </Text>
  );
}
