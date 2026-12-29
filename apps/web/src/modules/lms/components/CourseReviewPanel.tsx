"use client"; // Buttons and a message box inside Payload's forms.

import {
  Button,
  TextareaInput,
  toast,
  useConfig,
  useDocumentEvents,
  useDocumentInfo,
  useFormFields,
  useFormModified,
  useLocale,
} from "@payloadcms/ui";
import Link from "next/link";
import { useEffect, useState } from "react";

/* eslint-disable better-tailwindcss/no-unknown-classes -- Styled by the admin's own sheet: app/(payload)/custom.scss. */

import type { CourseReview } from "../../../payload-types";
import {
  type CourseGap,
  formatReviewDate,
  MAX_REVIEW_MESSAGE,
  REVIEW_STATES,
  reviewKindLabel,
  reviewSideLabel,
  type ReviewKind,
  type ReviewState,
} from "../review/definitions";

type Line = Pick<CourseReview, "id" | "kind" | "message" | "side" | "authorName" | "createdAt"> & {
  lesson?: { id: number; title?: string | null } | number | null;
};
type LessonChoice = { id: number; title?: string | null };

const FAILED = "L’opération a échoué. Vérifiez votre connexion, puis recommencez.";

/** Payload's answer, or its French message as an error. */
async function callApi(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, { credentials: "same-origin", ...init });
  const body = (await response.json().catch(() => null)) as {
    errors?: { message?: string }[];
  } | null;
  if (!response.ok) {
    throw new Error(body?.errors?.[0]?.message ?? FAILED);
  }
  return body;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : FAILED);

/** The newest first, with the titles of the lessons only. */
async function fetchLines(api: string, course: number, lesson?: number): Promise<Line[]> {
  const query = new URLSearchParams({
    "where[course][equals]": String(course),
    ...(lesson === undefined ? {} : { "where[lesson][equals]": String(lesson) }),
    pagination: "false",
    depth: "1",
    draft: "true",
    "populate[lessons][title]": "true",
  });
  for (const field of ["kind", "message", "side", "author", "lesson", "createdAt"]) {
    query.set(`select[${field}]`, "true");
  }
  return ((await callApi(`${api}/course-reviews?${query}`)) as { docs: Line[] }).docs;
}

async function fetchLessons(api: string, course: number): Promise<LessonChoice[]> {
  const query = new URLSearchParams({
    "where[course][equals]": String(course),
    draft: "true",
    depth: "0",
    pagination: "false",
    sort: "position",
    "select[title]": "true",
  });
  return ((await callApi(`${api}/lessons?${query}`)) as { docs: LessonChoice[] }).docs;
}

async function fetchGaps(api: string, course: number, locale: string): Promise<CourseGap[]> {
  const answer = await callApi(`${api}/courses/${course}/gaps?locale=${locale}`);
  return (answer as { gaps: CourseGap[] }).gaps;
}

const NEXT_STEP: Readonly<Record<ReviewState, { trainer: string; manager: string }>> = {
  draft: {
    trainer: "Le cours est en préparation. Quand il est prêt, envoyez-le en relecture.",
    manager:
      "Le cours est en préparation. Son formateur ou sa formatrice l’enverra en relecture ; vous pouvez aussi le faire à sa place.",
  },
  submitted: {
    trainer:
      "L’académie relit le cours : vous ne pouvez pas le modifier. Pour le corriger, reprenez la préparation, puis envoyez-le de nouveau.",
    manager:
      "Le cours attend votre relecture. Pour l’accepter, choisissez « Publier le cours » en haut de la page. Sinon, écrivez ce qu’il faut changer et demandez des modifications.",
  },
  changesRequested: {
    trainer:
      "L’académie demande des modifications : lisez son message, corrigez le cours, puis envoyez-le de nouveau.",
    manager: "Vous avez demandé des modifications. Le cours reviendra ici une fois corrigé.",
  },
  published: {
    trainer:
      "Le cours est en ligne. Vous pouvez le modifier : la version en ligne ne change pas avant une nouvelle publication.",
    manager:
      "Le cours est en ligne. Vos propres changements se publient directement ; ceux de son formateur ou de sa formatrice passent par une relecture.",
  },
};

const isState = (value: unknown): value is ReviewState =>
  REVIEW_STATES.some((state) => state.value === value);

const numberIn = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;

/** « Relecture », at the bottom of a course: its state in one sentence, the next step, and the comments (Task 8.4). */
export function CourseReviewPanel() {
  const { hasPublishPermission, id } = useDocumentInfo();
  const { state, round, trainer } = useFormFields(([fields]) => ({
    state: fields.reviewState?.value,
    round: fields.reviewRound?.value,
    trainer: fields.trainer?.value,
  }));
  if (typeof id !== "number" || !isState(state)) {
    return null; // Not saved yet.
  }
  // Typed as a boolean, but an object for a person bound to a site.
  const isManager = Boolean(hasPublishPermission);
  const side = isManager ? "manager" : "trainer";
  const hasTrainer = trainer !== null && trainer !== undefined;
  return (
    <section className="course-review" aria-labelledby="course-review">
      <h3 id="course-review">Relecture</h3>
      <p>
        {hasTrainer
          ? NEXT_STEP[state][side]
          : "Ce cours n’a pas de formateur ni de formatrice : il se publie sans relecture."}
      </p>
      <Gaps course={id} round={round} isManager={isManager} />
      <Thread
        // A publication from this page adds a line.
        key={String(round)}
        course={id}
        isManager={isManager}
        state={hasTrainer ? state : null}
      />
    </section>
  );
}

/** What the publication would refuse, under the eyes of whoever can complete it. Nothing when the course is complete. */
function Gaps({
  course,
  round,
  isManager,
}: Readonly<{ course: number; round: unknown; isManager: boolean }>) {
  const { config } = useConfig();
  const { code } = useLocale();
  const api = config.routes.api;
  // Changes with each save, also of a module or a lesson in a drawer.
  const { mostRecentUpdate } = useDocumentEvents();
  const [gaps, setGaps] = useState<readonly CourseGap[]>([]);

  useEffect(() => {
    let current = true;
    fetchGaps(api, course, code)
      .then((found) => current && setGaps(found))
      .catch((error: unknown) => toast.error(messageOf(error)));
    return () => {
      current = false;
    };
  }, [api, course, code, round, mostRecentUpdate]);

  const mine = gaps.filter(({ byAcademy }) => isManager || !byAcademy);
  return (
    <>
      {mine.length > 0 && (
        <>
          <h4>À compléter avant la publication</h4>
          <ul>
            {mine.map((gap) => (
              <li key={`${gap.kind}-${gap.id}-${gap.byAcademy}`}>
                <GapPlace gap={gap} admin={config.routes.admin} />
                <ul>
                  {gap.problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      {!isManager && gaps.some(({ byAcademy }) => byAcademy) && (
        <p>
          L’académie doit encore choisir la formation du catalogue. Vous pouvez envoyer le cours
          sans l’attendre.
        </p>
      )}
    </>
  );
}

function GapPlace({ gap, admin }: Readonly<{ gap: CourseGap; admin: string }>) {
  if (gap.kind === "course") {
    return <>Le cours</>;
  }
  return (
    <>
      {gap.kind === "module" ? "Module " : "Leçon "}
      <Link href={`${admin}/collections/${gap.kind}s/${gap.id}`}>{gap.title || "Sans titre"}</Link>
    </>
  );
}

/** The comments about one lesson, on the lesson itself. */
export function LessonReviewPanel() {
  const { id } = useDocumentInfo();
  const { config } = useConfig();
  const course = useFormFields(([fields]) => numberIn(fields.course?.value));
  if (typeof id !== "number" || course === undefined) {
    return null;
  }
  return (
    <section className="course-review" aria-labelledby="lesson-review">
      <h3 id="lesson-review">Commentaires sur cette leçon</h3>
      <p>
        L’envoi en relecture se fait depuis{" "}
        <Link href={`${config.routes.admin}/collections/courses/${course}`}>la page du cours</Link>.
      </p>
      <Thread course={course} lesson={id} isManager={false} state={null} />
    </section>
  );
}

function Thread({
  course,
  lesson,
  isManager,
  state,
}: Readonly<{
  course: number;
  lesson?: number;
  isManager: boolean;
  /** Null: comments only. */
  state: ReviewState | null;
}>) {
  const { config } = useConfig();
  const api = config.routes.api;
  const tenant = useFormFields(([fields]) => fields.tenant?.value);
  const unsaved = useFormModified();
  const [lines, setLines] = useState<Line[] | null>(null);
  const [lessons, setLessons] = useState<LessonChoice[]>([]);
  const [message, setMessage] = useState("");
  const [about, setAbout] = useState<number | undefined>(lesson);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const fail = (error: unknown) => toast.error(messageOf(error));
    fetchLines(api, course, lesson).then(setLines).catch(fail);
    if (lesson === undefined) {
      fetchLessons(api, course).then(setLessons).catch(fail);
    }
  }, [api, course, lesson]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const add = (kind: ReviewKind) =>
    run(async () => {
      await callApi(`${api}/course-reviews?depth=0`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ course, kind, message, lesson: about ?? null, tenant }),
      });
      if (kind !== "comment") {
        // Who may change the course has changed too: the whole page is shown again.
        window.location.reload();
        return;
      }
      setMessage("");
      setLines(await fetchLines(api, course, lesson));
    });
  const remove = (id: number) =>
    run(async () => {
      if (window.confirm("Supprimer ce commentaire ? Cette action est définitive.")) {
        await callApi(`${api}/course-reviews/${id}`, { method: "DELETE" });
        setLines(await fetchLines(api, course, lesson));
      }
    });
  const button = (kind: ReviewKind, label: string, primary = false) => (
    <Button
      buttonStyle={primary ? "primary" : "secondary"}
      disabled={
        busy ||
        (kind !== "comment" && unsaved) ||
        (kind !== "submitted" && kind !== "resumed" && message.trim() === "")
      }
      onClick={() => void add(kind)}
      type="button"
    >
      {label}
    </Button>
  );

  return (
    <>
      <TextareaInput
        path="course-review-message"
        label="Message"
        description={`Lu par l’académie et par la personne qui prépare le cours, jamais par les apprenants. ${MAX_REVIEW_MESSAGE} caractères au maximum.`}
        value={message}
        onChange={(event) => setMessage(event.target.value.slice(0, MAX_REVIEW_MESSAGE))}
        rows={3}
      />
      {lesson === undefined && lessons.length > 0 && (
        // Not Payload's SelectInput: its box has no name for a screen reader.
        <div className="field-type">
          <label className="field-label" htmlFor="course-review-lesson">
            Au sujet d’une leçon (facultatif)
          </label>
          <select
            id="course-review-lesson"
            value={about ?? ""}
            onChange={({ target }) =>
              setAbout(target.value === "" ? undefined : Number(target.value))
            }
          >
            <option value="">Tout le cours</option>
            {lessons.map(({ id, title }) => (
              <option key={id} value={id}>
                {title ?? "Sans titre"}
              </option>
            ))}
          </select>
        </div>
      )}
      {unsaved && state !== null && (
        <p>Enregistrez d’abord vos changements : les autres boutons s’activeront ensuite.</p>
      )}
      <div className="course-review__actions">
        {(state === "draft" || state === "changesRequested") &&
          button("submitted", "Envoyer en relecture", !isManager)}
        {state === "submitted" && !isManager && button("resumed", "Reprendre la préparation")}
        {(state === "submitted" || state === "published") &&
          isManager &&
          button("changesRequested", "Demander des modifications")}
        {button("comment", "Ajouter un commentaire")}
      </div>
      {lines !== null && lines.length === 0 && <p>Aucun échange pour le moment.</p>}
      {lines !== null && lines.length > 0 && (
        <ol className="course-review__lines">
          {lines.map((line) => (
            <li key={line.id}>
              <strong>{reviewKindLabel(line.kind)}</strong>
              {`, le ${formatReviewDate(line.createdAt)}, par ${line.authorName ?? "compte sans nom"} (${reviewSideLabel(line.side)})`}
              {lesson === undefined && typeof line.lesson === "object" && line.lesson !== null && (
                <>
                  {" "}
                  au sujet de{" "}
                  <Link href={`${config.routes.admin}/collections/lessons/${line.lesson.id}`}>
                    {line.lesson.title ?? "une leçon"}
                  </Link>
                </>
              )}
              {line.message && <p>{line.message}</p>}
              {isManager && line.kind === "comment" && (
                <Button
                  buttonStyle="secondary"
                  size="small"
                  disabled={busy}
                  onClick={() => void remove(line.id)}
                  type="button"
                >
                  Supprimer ce commentaire
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
