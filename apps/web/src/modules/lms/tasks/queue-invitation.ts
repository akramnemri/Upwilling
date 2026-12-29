import type { PayloadRequest } from "payload";

export const COURSE_INVITATION_TASK = "courseInvitation";

/** In the caller's transaction. The job holds a number only: neither the address nor the link. */
export async function queueCourseInvitation(
  req: PayloadRequest,
  enrollmentId: number,
): Promise<void> {
  await req.payload.jobs.queue({ task: COURSE_INVITATION_TASK, input: { enrollmentId }, req });
}
