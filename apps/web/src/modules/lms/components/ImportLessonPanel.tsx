"use client"; // Reads the chosen file, and the state of the open document in Payload's admin.
/* eslint-disable better-tailwindcss/no-unknown-classes -- Payload's own classes, and ours from custom.scss: this is the admin. */

import { Button, useConfig, useDocumentInfo, useFormModified, useLocale } from "@payloadcms/ui";
import { useId, useRef, useState } from "react";

import type { LessonImportAnswer } from "../services/import-lesson";

type State =
  | { step: "choose" }
  | { step: "busy" }
  | { step: "answered"; file: File; answer: LessonImportAnswer }
  | { step: "failed"; message: string };

const FAILED = "L’import n’a pas abouti. Vérifiez votre connexion, puis réessayez.";

const isAnswer = (value: unknown): value is LessonImportAnswer =>
  typeof value === "object" && value !== null && "accepted" in value && "remarks" in value;

/**
 * « Importer du Markdown » (Task 8.5). The file is checked first; the lesson changes only after a second click, and the
 * page is then loaded again to show the new draft.
 */
export function ImportLessonPanel() {
  const { id, hasSavePermission } = useDocumentInfo();
  const { config } = useConfig();
  const { code } = useLocale();
  const modified = useFormModified();
  const input = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const [state, setState] = useState<State>({ step: "choose" });

  if (!hasSavePermission) {
    return null;
  }

  const send = async (file: File, save: boolean) => {
    setState({ step: "busy" });
    try {
      const response = await fetch(
        `${config.routes.api}/lessons/${id}/markdown?locale=${code}&save=${save}`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "text/markdown" },
          body: file,
        },
      );
      const answer: unknown = await response.json();
      if (!isAnswer(answer)) {
        setState({ step: "failed", message: FAILED });
      } else if (answer.saved) {
        window.location.reload();
      } else {
        setState({ step: "answered", file, answer });
      }
    } catch {
      setState({ step: "failed", message: FAILED });
    }
  };

  const reset = () => {
    setState({ step: "choose" });
    if (input.current !== null) {
      input.current.value = "";
    }
  };

  return (
    <div className="field-type lesson-markdown">
      <label className="field-label" htmlFor={fieldId}>
        Importer du Markdown
      </label>
      {id === undefined ? (
        <p>Enregistrez d’abord la leçon.</p>
      ) : (
        <>
          <p>
            Remplace le contenu de la leçon par celui d’un fichier .md, en brouillon. L’ancien reste
            dans « Versions ».
          </p>
          <input
            ref={input}
            id={fieldId}
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            disabled={state.step === "busy"}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file !== undefined) {
                void send(file, false);
              }
            }}
          />
          <div aria-live="polite">
            {state.step === "busy" ? <p>Lecture du fichier…</p> : null}
            {state.step === "failed" ? <p>{state.message}</p> : null}
            {state.step === "answered" ? <Answer answer={state.answer} /> : null}
          </div>
          {state.step === "answered" && state.answer.accepted ? (
            <>
              {modified ? (
                <p>
                  Enregistrez ou annulez d’abord vos changements en cours : ils seraient perdus.
                </p>
              ) : null}
              <Button size="small" disabled={modified} onClick={() => void send(state.file, true)}>
                Remplacer le contenu
              </Button>
            </>
          ) : null}
          {state.step === "answered" || state.step === "failed" ? (
            <Button size="small" buttonStyle="secondary" onClick={reset}>
              {state.step === "answered" && state.answer.accepted
                ? "Annuler"
                : "Choisir un autre fichier"}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

function verdict({ accepted, remarks }: LessonImportAnswer): string {
  if (!accepted) {
    return "Fichier refusé, la leçon n’a pas changé :";
  }
  return remarks.length === 0
    ? "Fichier prêt, rien à signaler."
    : "Fichier prêt, avec des points à vérifier :";
}

function Answer({ answer }: { answer: LessonImportAnswer }) {
  const { accepted, title, remarks, more } = answer;
  return (
    <>
      <p>
        <strong>{verdict(answer)}</strong>
      </p>
      {remarks.length === 0 ? null : (
        <ul>
          {remarks.map(({ line, message }) => (
            <li key={`${line} ${message}`}>
              {line > 0 ? `Ligne ${line} : ` : ""}
              {message}
            </li>
          ))}
          {more > 0 ? <li>Et {more} de plus.</li> : null}
        </ul>
      )}
      {accepted ? (
        <p>
          {title === null ? "Le titre de la leçon ne change pas." : `Nouveau titre : « ${title} ».`}
        </p>
      ) : null}
    </>
  );
}
