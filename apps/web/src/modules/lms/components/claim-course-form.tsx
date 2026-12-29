"use client";

import { Alert, Stack, SubmitButton, Text } from "@upwilling/design-system/react";
import { useActionState } from "react";

import { claimCourseAction, type ClaimState } from "../server/actions";

/** On success the action leads to the course. The link's secret is in a cookie, never here. */
export function ClaimCourseForm() {
  const [state, action] = useActionState<ClaimState>(claimCourseAction, { status: "idle" });
  return (
    <Stack gap="4" align="start">
      {state.status === "error" && (
        <Alert tone="danger" role="alert">
          {state.message}
        </Alert>
      )}
      <form action={action}>
        <Stack gap="4" align="start">
          <Text>Ouvrez votre accès au cours avec ce compte.</Text>
          <SubmitButton pendingLabel="Ouverture en cours">Ouvrir mon accès</SubmitButton>
        </Stack>
      </form>
    </Stack>
  );
}
