import type { Payload, TaskConfig } from "payload";

import { getEnv } from "../../../lib/env";
import { inTransaction } from "../../commerce/server";
import { siteUrl } from "../../core/payload";
import { sendSiteEmail } from "../../notifications";
import { LMS_SITE } from "../definitions";
import { addDays, CLAIM_LINK_PATH, LINK_LIFETIME_DAYS } from "../enrollments/definitions";
import { hashToken, newToken } from "../enrollments/token";
import { onlineCoursesOpen } from "../services/course-access";
import { lockEnrollment } from "../services/enrollment-lock";
import { invitationEmail, type InvitationFacts } from "./invitation-email";
import { COURSE_INVITATION_TASK } from "./queue-invitation";

/** Makes a new link, which replaces the previous one. Null when there is nobody left to invite. */
async function prepareInvitation(
  payload: Payload,
  enrollmentId: number,
  now: Date,
): Promise<{ to: string; facts: Omit<InvitationFacts, "siteName"> } | null> {
  return inTransaction(payload, async (req) => {
    const enrollment = await lockEnrollment(req, enrollmentId);
    const endsAt = enrollment?.endsAt ? new Date(enrollment.endsAt) : null;
    if (
      enrollment?.status !== "invited" ||
      (endsAt !== null && endsAt <= now) ||
      !(await onlineCoursesOpen(req))
    ) {
      return null;
    }
    const course = await payload.findByID({
      collection: "courses",
      id: typeof enrollment.course === "object" ? enrollment.course.id : enrollment.course,
      select: { title: true },
      depth: 0,
      overrideAccess: true,
      req,
    });
    const token = newToken();
    const linkExpiresAt = addDays(now, LINK_LIFETIME_DAYS);
    await payload.update({
      collection: "enrollments",
      id: enrollment.id,
      data: { tokenHash: hashToken(token), linkExpiresAt: linkExpiresAt.toISOString() },
      depth: 0,
      overrideAccess: true,
      req,
    });
    return {
      to: enrollment.email,
      facts: {
        course: course.title,
        startsAt: new Date(enrollment.startsAt ?? now),
        endsAt,
        linkExpiresAt,
        fromCompany: enrollment.origin === "order",
        url: `${siteUrl(LMS_SITE, getEnv())}${CLAIM_LINK_PATH}?token=${token}`,
      },
    };
  });
}

/**
 * Sends the personal link of an enrollment (Task 8.2). Worker only, retried like `sendEmail`; every try makes another link, so
 * the last email received is the one that works. Runs as the system on the number our own hook queued.
 */
export const courseInvitationTask: TaskConfig<"courseInvitation"> = {
  slug: COURSE_INVITATION_TASK,
  label: "Envoyer un accès à un cours",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [{ name: "enrollmentId", type: "number", required: true }],
  outputSchema: [{ name: "sent", type: "checkbox", required: true }],
  handler: async ({ input, req }) => {
    const invitation = await prepareInvitation(req.payload, input.enrollmentId, new Date());
    if (invitation === null) {
      return { output: { sent: false } };
    }
    await sendSiteEmail(req.payload, {
      site: LMS_SITE,
      to: invitation.to,
      content: (siteName) => invitationEmail({ ...invitation.facts, siteName }),
    });
    return { output: { sent: true } };
  },
};
