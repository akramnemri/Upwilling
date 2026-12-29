import type {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  PayloadRequest,
} from "payload";

import type { Course } from "../../payload-types";
import { whilePublishingCourse } from "./draft-saves";
import { courseGaps, partsToPublish, refuseIncomplete } from "./review/completeness";
import { lockCourse, recordStep } from "./review/course-review";
import { requireReviewed } from "./review/hooks";
import { queueReviewEmails } from "./tasks/queue-review-email";

/**
 * Before Payload checks the course itself, so that the refusal names everything at once. The lock keeps its trainer from
 * changing a lesson in between. Scripts, without a user, only meet Payload's own checks.
 */
export const refuseIncompleteCourse: CollectionBeforeChangeHook<Course> = async ({
  data,
  originalDoc,
  req,
}) => {
  if (data._status === "published" && originalDoc?.id !== undefined && req.user !== null) {
    await lockCourse(req, originalDoc.id);
    refuseIncomplete(await courseGaps(req, originalDoc.id, data), "de le publier");
  }
  return data;
};

/**
 * Publishing a course publishes the latest version of its modules and lessons, in the same transaction: what learners
 * see is always one version of the whole course. Lessons marked « Ne pas publier » are left as they are.
 * What a trainer prepared must have been reviewed (Task 8.4).
 */
export const publishParts: CollectionAfterChangeHook<Course> = async ({ doc, req }) => {
  if (doc._status !== "published") {
    return doc;
  }
  const reviewed = await requireReviewed(req, doc);
  await whilePublishingCourse(req, async () => {
    await publishAll(req, "modules", doc.id);
    await publishAll(req, "lessons", doc.id);
  });
  const id = await recordStep(req, doc.id, "published", "academy");
  // The answer to a submission. The academy's own corrections of a course already online are not announced.
  if (reviewed?.kind === "submitted") {
    await queueReviewEmails(req, { id, kind: "published", course: doc.id });
  }
  // Read before the step was recorded: the admin's screen shows what this returns.
  return req.user === null ? doc : { ...doc, reviewState: "published", reviewRound: id };
};

async function publishAll(
  req: PayloadRequest,
  collection: "modules" | "lessons",
  courseId: number,
): Promise<void> {
  const { docs } = await req.payload.find({
    ...partsToPublish(collection, courseId),
    select: {},
    overrideAccess: true, // publishing the course was authorised; its parts follow
    req,
  });
  for (const { id } of docs) {
    await req.payload.update({
      collection,
      id,
      data: { _status: "published" },
      depth: 0,
      overrideAccess: true,
      req,
    });
  }
}
