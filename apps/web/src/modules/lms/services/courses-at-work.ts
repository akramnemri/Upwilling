import { createLocalReq, type Payload, type TypedUser } from "payload";

import { lmsUser } from "../access";
import { lastSteps } from "../review/course-review";
import type { ReviewState } from "../review/definitions";

export type CourseAtWork = {
  readonly id: number;
  readonly title: string;
  readonly state: ReviewState;
  /** When the course entered this state, if it was ever submitted. */
  readonly since: string | null;
};

/** For the admin's first page: the courses a manager has to review, or a trainer's own. Null for everybody else. */
export async function findCoursesAtWork(
  payload: Payload,
  user: TypedUser | null,
): Promise<{ readonly for: "manager" | "trainer"; readonly courses: CourseAtWork[] } | null> {
  if (user === null) {
    return null;
  }
  const req = await createLocalReq({ user }, payload);
  const person = await lmsUser(req);
  if (person === null) {
    return null;
  }
  const steps = await lastSteps(req);
  const submitted = [...steps].filter(([, { kind }]) => kind === "submitted").map(([id]) => id);
  if (person.kind === "manager" && submitted.length === 0) {
    return { for: "manager", courses: [] };
  }
  const { docs } = await payload.find({
    collection: "courses",
    ...(person.kind === "manager" ? { where: { id: { in: submitted } } } : {}),
    draft: true,
    select: { title: true, reviewState: true },
    depth: 0,
    pagination: false,
    overrideAccess: false,
    user,
    req,
  });
  const courses = docs.map(({ id, title, reviewState }) => ({
    id,
    title,
    state: reviewState ?? "draft",
    since: steps.get(id)?.createdAt ?? null,
  }));
  // The one that has waited longest first.
  return {
    for: person.kind,
    courses: courses.toSorted((a, b) => (a.since ?? "").localeCompare(b.since ?? "")),
  };
}
