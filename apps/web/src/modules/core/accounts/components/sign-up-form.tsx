"use client";

import { Alert, Field, Input, Stack, SubmitButton, Text } from "@upwilling/design-system/react";
import { useActionState } from "react";

import { TURNSTILE_ACTIONS } from "../../anti-bot/constants";
import { TurnstileWidget } from "../../anti-bot/turnstile-widget";
import { signUpAction, type SignUpState } from "../actions";
import { MIN_PASSWORD_LENGTH } from "../password";

const REQUIRED = "(obligatoire)";

/**
 * Sign-up form (Task 3.4b). After sending, it shows the same message whether or not the address was new.
 * Turnstile (Task 3.4e) guards it; the site key comes from the server at request time.
 */
export function SignUpForm({ turnstileSiteKey }: Readonly<{ turnstileSiteKey: string }>) {
  const [state, action] = useActionState<SignUpState, FormData>(signUpAction, { status: "idle" });
  const error = state.status === "error" ? state : null;

  return (
    <Stack gap="6">
      {/* On the page from the start, so the confirmation is announced when it appears. */}
      <div role="status">
        {state.status === "sent" && (
          <Alert tone="success" title="Vérifiez votre boîte de réception">
            Nous venons d’envoyer un e-mail à l’adresse indiquée. Ouvrez le lien qu’il contient pour
            activer votre compte. Pensez à regarder dans les indésirables.
          </Alert>
        )}
      </div>
      {state.status !== "sent" && (
        <form action={action} noValidate>
          <Stack gap="4" align="start">
            {error !== null && error.field === undefined && (
              <Alert tone="danger" role="alert">
                {error.message}
              </Alert>
            )}
            <Field
              label="Adresse e-mail"
              required
              requiredLabel={REQUIRED}
              error={error?.field === "email" ? error.message : undefined}
              className="w-full"
            >
              {(control) => (
                <Input
                  name="email"
                  type="email"
                  autoComplete="email"
                  defaultValue={error?.email ?? ""}
                  {...control}
                />
              )}
            </Field>
            <Field
              label="Mot de passe"
              required
              requiredLabel={REQUIRED}
              help={`Au moins ${MIN_PASSWORD_LENGTH} caractères. Une phrase facile à retenir fait un bon mot de passe.`}
              error={error?.field === "password" ? error.message : undefined}
              className="w-full"
            >
              {(control) => (
                <Input name="password" type="password" autoComplete="new-password" {...control} />
              )}
            </Field>
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              action={TURNSTILE_ACTIONS.signUp}
              resetSignal={state}
            />
            <SubmitButton pendingLabel="Création du compte en cours">Créer mon compte</SubmitButton>
          </Stack>
        </form>
      )}
      <Text size="sm" tone="muted">
        Les e-mails de confirmation peuvent mettre quelques minutes à arriver.
      </Text>
    </Stack>
  );
}
