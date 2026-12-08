"use client";

import {
  Alert,
  Field,
  Input,
  Link,
  Stack,
  SubmitButton,
  Text,
} from "@upwilling/design-system/react";
import { useActionState } from "react";

import { resetPasswordAction, type ResetPasswordState } from "../actions";
import { MIN_PASSWORD_LENGTH } from "../password";
import { ACCOUNT_PATHS } from "../paths";

const REQUIRED = "(obligatoire)";

/**
 * New password from the reset email's link (Task 3.4c). On success the action sends the visitor to the login
 * page (D2). The token travels in a hidden field: the page itself changes nothing on GET.
 */
export function ResetPasswordForm({ token }: Readonly<{ token: string }>) {
  const [state, action] = useActionState<ResetPasswordState, FormData>(resetPasswordAction, {
    status: "idle",
  });
  const error = state.status === "error" ? state : null;

  if (state.status === "invalidLink") {
    return (
      <Alert tone="danger" role="alert" title="Lien invalide ou expiré">
        <Text>
          Ce lien a déjà servi ou a plus d’une heure.{" "}
          <Link href={ACCOUNT_PATHS.forgotPassword}>Demandez un nouveau lien</Link>.
        </Text>
      </Alert>
    );
  }

  return (
    <form action={action} noValidate>
      <input type="hidden" name="token" value={token} />
      <Stack gap="4" align="start">
        {error !== null && error.field === undefined && (
          <Alert tone="danger" role="alert">
            {error.message}
          </Alert>
        )}
        <Field
          label="Nouveau mot de passe"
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
        <SubmitButton pendingLabel="Enregistrement en cours">
          Enregistrer le mot de passe
        </SubmitButton>
      </Stack>
    </form>
  );
}
