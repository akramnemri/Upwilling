import Link from "next/link";
import type { ServerProps } from "payload";

/* eslint-disable better-tailwindcss/no-unknown-classes -- Styled by the admin's own sheet: app/(payload)/custom.scss. */

import { formatReviewDate, reviewStateLabel } from "../review/definitions";
import { findCoursesAtWork } from "../services/courses-at-work";

/**
 * Top of the admin's first page (Task 8.4): what waits for the academy's managers, or where a trainer's courses are. Nothing for
 * anybody else.
 */
export async function CoursesAtWork({ payload, user }: ServerProps) {
  const work = await findCoursesAtWork(payload, user ?? null);
  if (work === null) {
    return null;
  }
  const isManager = work.for === "manager";
  const list = `${payload.config.routes.admin}/collections/courses`;
  return (
    <section className="courses-at-work" aria-labelledby="courses-at-work">
      <h2 id="courses-at-work">{isManager ? "Cours à relire" : "Mes cours"}</h2>
      {work.courses.length === 0 ? (
        <p>
          {isManager
            ? "Aucun cours n’attend de relecture."
            : "Vous n’avez pas encore de cours. Créez-en un, ou demandez à l’académie de vous en attribuer un."}
        </p>
      ) : (
        <ul>
          {work.courses.map(({ id, title, state, since }) => (
            <li key={id}>
              <Link href={`${list}/${id}`} prefetch={false}>
                {title}
              </Link>
              {isManager ? "" : ` : ${reviewStateLabel(state)}`}
              {since !== null && ` (depuis le ${formatReviewDate(since)})`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
