"use client";

import { Alert, ButtonLink, Stack, SubmitButton, Text } from "@upwilling/design-system/react";
import { useActionState } from "react";

import { verifyEmailAction, type VerifyState } from "../actions";
import { ACCOUNT_PATHS } from "../paths";

/**
 * Confirms the address from the email's link (Task 3.4b). A button, not an automatic check on page load: a GET
 * must not change data (link previews and mail scanners open links), and Next.js forbids it during rendering.
 */
export function VerifyEmailForm({ token }: Readonly<{ token: string }>) {
  const [state, action] = useActionState<VerifyState, FormData>(verifyEmailAction, {
    status: "idle",
  });

  return (
    <Stack gap="4" align="start">
      <div role="status">
        {state.status === "verified" && (
          <Alert tone="success" title="Adresse e-mail confirmée">
            Votre compte est activé. Vous pouvez maintenant vous connecter.
          </Alert>
        )}
      </div>
      {state.status === "invalid" && (
        <Alert tone="danger" role="alert" title="Lien invalide ou déjà utilisé">
          Si votre adresse est déjà confirmée, connectez-vous. Sinon, inscrivez-vous à nouveau avec
          la même adresse : vous recevrez un nouveau lien.
        </Alert>
      )}
      {state.status === "error" && (
        <Alert tone="danger" role="alert">
          {state.message}
        </Alert>
      )}
      {state.status === "verified" ? (
        <ButtonLink href={ACCOUNT_PATHS.login}>Me connecter</ButtonLink>
      ) : (
        <form action={action}>
          <input type="hidden" name="token" value={token} />
          <Stack gap="4" align="start">
            <Text>Pour activer votre compte, confirmez votre adresse e-mail.</Text>
            <SubmitButton pendingLabel="Confirmation en cours">
              Confirmer mon adresse e-mail
            </SubmitButton>
          </Stack>
        </form>
      )}
    </Stack>
  );
}
