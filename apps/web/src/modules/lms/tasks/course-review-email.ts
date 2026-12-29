import type { TaskConfig } from "payload";

import type { CourseReview, User } from "../../../payload-types";
import { hasRole, isSuperAdmin, siteIdsWithRole } from "../../core/access/roles";
import { siteIdOf } from "../../core/payload";
import { sendSiteEmail } from "../../notifications";
import { LMS_SITE } from "../definitions";
import { courseReview } from "../review/course-review";
import { COURSE_REVIEW_EMAIL_TASK } from "./queue-review-email";
import { isAnnounced, reviewEmail } from "./review-email";

/** Rights and assignments may have changed since the step was recorded. */
function stillConcerned(
  review: CourseReview,
  user: User,
  now: { academy: number; trainer: number | null; lastStep: number | undefined },
): boolean {
  if (review.kind === "submitted") {
    // Already answered or taken back: nothing left to review.
    return (
      now.lastStep === review.id &&
      (isSuperAdmin(user) || siteIdsWithRole(user, "manager").includes(now.academy))
    );
  }
  return now.trainer === user.id && hasRole(user, "trainer");
}

/**
 * Tells one person about one step of a review (Task 8.4). Worker only, retried like `sendEmail`. Runs as the system on the
 * numbers our own hooks queued.
 */
export const courseReviewEmailTask: TaskConfig<"courseReviewEmail"> = {
  slug: COURSE_REVIEW_EMAIL_TASK,
  label: "Prévenir de la relecture d’un cours",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [
    { name: "reviewId", type: "number", required: true },
    { name: "recipientId", type: "number", required: true },
    { name: "url", type: "text", required: true },
  ],
  outputSchema: [{ name: "sent", type: "checkbox", required: true }],
  handler: async ({ input, req }) => {
    const system = { depth: 0, disableErrors: true, overrideAccess: true, req } as const;
    const review = await req.payload.findByID({
      collection: "course-reviews",
      id: input.reviewId,
      ...system,
    });
    const user = await req.payload.findByID({
      collection: "users",
      id: input.recipientId,
      ...system,
    });
    const courseId = typeof review?.course === "object" ? review.course.id : review?.course;
    if (review === null || user === null || courseId === undefined) {
      return { output: { sent: false } };
    }
    const { kind } = review;
    const { step, trainer } = await courseReview(req, courseId);
    const academy = await siteIdOf(req, LMS_SITE);
    if (
      !isAnnounced(kind) ||
      !stillConcerned(review, user, { academy, trainer, lastStep: step?.id })
    ) {
      return { output: { sent: false } };
    }
    // The title being prepared, which both sides see in the admin.
    const course = await req.payload.findByID({
      collection: "courses",
      id: courseId,
      draft: true,
      select: { title: true },
      ...system,
    });
    const facts = { course: course?.title ?? "", message: review.message ?? null, url: input.url };
    await sendSiteEmail(req.payload, {
      site: LMS_SITE,
      to: user.email,
      content: (siteName) => reviewEmail(kind, { ...facts, siteName }),
    });
    return { output: { sent: true } };
  },
};
