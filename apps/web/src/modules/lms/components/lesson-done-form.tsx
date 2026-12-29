"use client";

import { Alert, Badge, Stack, SubmitButton } from "@upwilling/design-system/react";
import { useActionState } from "react";

import { type LessonDoneState, setLessonDoneAction } from "../server/actions";

/** « Marquer comme terminée » and its undo: one button, which keeps the focus. Also works before or without JavaScript. */
export function LessonDoneForm({ lessonId, done }: Readonly<{ lessonId: number; done: boolean }>) {
  const [state, action] = useActionState<LessonDoneState, FormData>(setLessonDoneAction, {
    status: "idle",
  });
  return (
    <Stack gap="4" align="start">
      {/* On the page from the start, so that the change is announced. */}
      <div role="status">{done && <Badge tone="success">Leçon terminée</Badge>}</div>
      {state.status === "error" && (
        <Alert tone="danger" role="alert">
          {state.message}
        </Alert>
      )}
      <form action={action}>
        <input type="hidden" name="lesson" value={lessonId} />
        <input type="hidden" name="done" value={done ? "0" : "1"} />
        <SubmitButton
          variant={done ? "secondary" : "primary"}
          pendingLabel="Enregistrement en cours"
        >
          {done ? "Marquer comme non terminée" : "Marquer comme terminée"}
        </SubmitButton>
      </form>
    </Stack>
  );
}
