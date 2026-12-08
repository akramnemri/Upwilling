"use client";

import { Alert, Field, Input, Stack, SubmitButton } from "@upwilling/design-system/react";
import { useActionState } from "react";

import { logInAction, type LogInState } from "../actions";

const REQUIRED = "(obligatoire)";

/** Login form (Task 3.4b). On success the action redirects to the account page. */
export function LogInForm() {
  const [state, action] = useActionState<LogInState, FormData>(logInAction, { status: "idle" });
  const error = state.status === "error" ? state : null;

  return (
    <form action={action} noValidate>
      <Stack gap="4" align="start">
        {error !== null && (
          <Alert tone="danger" role="alert">
            {error.message}
          </Alert>
        )}
        <Field label="Adresse e-mail" required requiredLabel={REQUIRED} className="w-full">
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
        <Field label="Mot de passe" required requiredLabel={REQUIRED} className="w-full">
          {(control) => (
            <Input name="password" type="password" autoComplete="current-password" {...control} />
          )}
        </Field>
        <SubmitButton pendingLabel="Connexion en cours">Me connecter</SubmitButton>
      </Stack>
    </form>
  );
}
