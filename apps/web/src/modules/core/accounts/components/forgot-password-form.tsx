"use client";

import { Alert, Field, Input, Stack, SubmitButton, Text } from "@upwilling/design-system/react";
import { useActionState } from "react";

import { forgotPasswordAction, type ForgotPasswordState } from "../actions";

const REQUIRED = "(obligatoire)";

/** « Forgot password » (Task 3.4c). The same answer whether or not an account exists for the address. */
export function ForgotPasswordForm() {
  const [state, action] = useActionState<ForgotPasswordState, FormData>(forgotPasswordAction, {
    status: "idle",
  });
  const error = state.status === "error" ? state : null;

  return (
    <Stack gap="6">
      {/* On the page from the start, so the confirmation is announced when it appears. */}
      <div role="status">
        {state.status === "sent" && (
          <Alert tone="success" title="Vérifiez votre boîte de réception">
            Si un compte existe avec cette adresse, nous venons de lui envoyer un lien pour choisir
            un nouveau mot de passe. Le lien fonctionne une fois, pendant une heure. Pensez à
            regarder dans les indésirables.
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
            <Text>
              Saisissez l’adresse e-mail de votre compte : nous vous enverrons un lien pour choisir
              un nouveau mot de passe.
            </Text>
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
            <SubmitButton pendingLabel="Envoi en cours">Recevoir le lien</SubmitButton>
          </Stack>
        </form>
      )}
    </Stack>
  );
}
