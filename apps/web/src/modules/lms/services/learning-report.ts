import type { Payload } from "payload";

import { countKeptEvents } from "../../analytics/server";
import { isSuperAdmin, siteIdsWithRole } from "../../core";
import { findTenantId } from "../../core/server";
import { LMS_SITE } from "../definitions";
import { type CourseLine, LEARNING_EVENTS, toLearningReport } from "../learning/report";

type MaybeUser = Parameters<typeof isSuperAdmin>[0];

/**
 * Who may read how the courses are followed: super admins and the academy's managers. Not the trainers: they know their learners by
 * name, and nobody asked for it yet (ADR-043).
 */
export async function canReadLearningReport(user: MaybeUser): Promise<boolean> {
  if (isSuperAdmin(user)) {
    return true;
  }
  const managed = siteIdsWithRole(user, "manager");
  // No role anywhere: no need to ask which site is the academy.
  return managed.length > 0 && managed.includes(await findTenantId(LMS_SITE));
}

export type LearningFigures = {
  readonly courses: readonly (CourseLine & { readonly title: string })[];
  /** Titles of the courses with too few people, in alphabetical order. */
  readonly tooSmall: readonly string[];
};

/** Every course, over the months the events are kept. The caller has checked its reader. */
export async function findLearningReport(
  payload: Payload,
  now: Date = new Date(),
): Promise<LearningFigures> {
  const { courses, tooSmall } = toLearningReport(
    await countKeptEvents(payload, await findTenantId(LMS_SITE), LEARNING_EVENTS, now),
  );
  const { docs } = await payload.find({
    collection: "courses",
    where: { id: { in: [...courses.map(({ courseId }) => courseId), ...tooSmall] } },
    select: { title: true },
    depth: 0,
    pagination: false,
    // The caller has checked its reader, who may read them all.
    overrideAccess: true,
  });
  const titles = new Map(docs.map(({ id, title }) => [id, title ?? ""]));
  const titleOf = (id: number) => titles.get(id) ?? "Cours supprimé";
  return {
    courses: courses.map((line) => ({ ...line, title: titleOf(line.courseId) })),
    tooSmall: tooSmall.map(titleOf).sort((a, b) => a.localeCompare(b, "fr")),
  };
}
