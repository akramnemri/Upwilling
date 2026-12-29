"use client";

import { Alert, Stack, SubmitButton, Text } from "@upwilling/design-system/react";
import { useActionState } from "react";

import { claimCourseAction, type ClaimState } from "../server/actions";

export function ClaimCourseForm({ token }: Readonly<{ token: string }>) {
  const [state, action] = useActionState<ClaimState, FormData>(claimCourseAction, {
    status: "idle",
  });
  return (
    <Stack gap="4" align="start">
      <div role="status">
        {state.status === "opened" && (
          <Alert tone="success" title="Votre accès est ouvert">
            Votre compte donne maintenant accès au cours « {state.course} ». {state.period}
          </Alert>
        )}
      </div>
      {state.status === "error" && (
        <Alert tone="danger" role="alert">
          {state.message}
        </Alert>
      )}
      {state.status !== "opened" && (
        <form action={action}>
          <input type="hidden" name="token" value={token} />
          <Stack gap="4" align="start">
            <Text>Ouvrez votre accès au cours avec ce compte.</Text>
            <SubmitButton pendingLabel="Ouverture en cours">Ouvrir mon accès</SubmitButton>
          </Stack>
        </form>
      )}
    </Stack>
  );
}
