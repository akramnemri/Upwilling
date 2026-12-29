import {
  APIError,
  ValidationError,
  type CollectionAfterChangeHook,
  type PayloadRequest,
} from "payload";

import type { Course } from "../../payload-types";
import { whilePublishingCourse } from "./draft-saves";
import { recordStep } from "./review/course-review";
import { requireReviewed } from "./review/hooks";
import { queueReviewEmails } from "./tasks/queue-review-email";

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
    collection,
    where: {
      and: [
        { course: { equals: courseId } },
        ...(collection === "lessons" ? [{ heldBack: { not_equals: true } }] : []),
      ],
    },
    draft: true,
    select: { title: true },
    depth: 0,
    pagination: false,
    overrideAccess: true, // publishing the course was authorised; its parts follow
    req,
  });
  for (const { id, title } of docs) {
    try {
      await req.payload.update({
        collection,
        id,
        data: { _status: "published" },
        depth: 0,
        overrideAccess: true,
        req,
      });
    } catch (error) {
      throw incompletePart(error, collection, title) ?? error;
    }
  }
}

/** Drafts are saved incomplete; publishing checks them. The manager must learn which module or lesson to fix. */
function incompletePart(
  error: unknown,
  collection: "modules" | "lessons",
  title: string | null | undefined,
): Error | null {
  if (!(error instanceof ValidationError)) {
    return null;
  }
  const kind = collection === "modules" ? "Le module" : "La leçon";
  // The editor adds a summary in English (« block node failed to validate: … ») to the French message of each field.
  const byField = error.data.errors.filter(
    ({ message }) => !message.includes("failed to validate"),
  );
  const problems = (byField.length > 0 ? byField : error.data.errors).map(
    ({ label, message, path }) => `${typeof label === "string" ? label : path} : ${message}`,
  );
  return new APIError(
    `${kind} « ${title ?? "sans titre"} » est à compléter avant de publier le cours. ${problems.join(" ")}`,
    400,
    undefined,
    true,
  );
}
