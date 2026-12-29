import type { PayloadRequest } from "payload";

import { getEnv } from "../../../lib/env";
import { siteIdsWithRole } from "../../core/access/roles";
import { adminUrl, siteIdOf } from "../../core/payload";
import { LMS_SITE } from "../definitions";
import { courseReview } from "../review/course-review";
import type { AnnouncedStep } from "./review-email";

export const COURSE_REVIEW_EMAIL_TASK = "courseReviewEmail";

/** The academy's managers; without any, the super admins, so that a submitted course never waits unseen. */
async function reviewerIds(req: PayloadRequest): Promise<number[]> {
  const academy = await siteIdOf(req, LMS_SITE);
  const accounts = async (role: "staff" | "superAdmin") =>
    (
      await req.payload.find({
        collection: "users",
        where: { roles: { contains: role } },
        select: { roles: true, tenants: true },
        depth: 0,
        pagination: false,
        overrideAccess: true, // only ids leave this function
        req,
      })
    ).docs;
  const managers = (await accounts("staff")).filter((user) =>
    siteIdsWithRole(user, "manager").includes(academy),
  );
  return (managers.length > 0 ? managers : await accounts("superAdmin")).map(({ id }) => id);
}

/**
 * One job per person, in the caller's transaction: no step without its emails, no email without its step, and one failed address
 * does not send the others twice. The job holds numbers, and the link: only the admin's container knows its own address.
 */
export async function queueReviewEmails(
  req: PayloadRequest,
  review: { id: number; kind: AnnouncedStep; course: number },
): Promise<void> {
  const recipients =
    review.kind === "submitted"
      ? await reviewerIds(req)
      : [(await courseReview(req, review.course)).trainer].filter((id) => id !== null);
  const { routes } = req.payload.config;
  for (const recipientId of recipients) {
    await req.payload.jobs.queue({
      task: COURSE_REVIEW_EMAIL_TASK,
      input: {
        reviewId: review.id,
        recipientId,
        url: `${adminUrl(getEnv())}${routes.admin}/collections/courses/${review.course}`,
      },
      req,
    });
  }
}
