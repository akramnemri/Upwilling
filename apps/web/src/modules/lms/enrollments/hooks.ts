import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type PayloadRequest,
  type Where,
} from "payload";

import type { Enrollment } from "../../../payload-types";
import { FEATURE_COPY } from "../../core";
import { onlineCoursesOpen } from "../services/course-access";
import { lockEnrollment } from "../services/enrollment-lock";
import { queueCourseInvitation } from "../tasks/queue-invitation";
import { stateAt } from "./definitions";

/**
 * Rules of the enrollments (Task 8.2), for a manager in the admin and for our own services alike. The state is worked out here
 * from the dates and the account; the only one a person chooses is « Accès retiré ».
 */

export const ENROLLMENT_MESSAGES = {
  closed: `Les cours en ligne sont fermés : cochez d’abord « ${FEATURE_COPY.onlineCourses.label} » dans « Réglages du site ».`,
  changed: "Cet accès vient de changer. Rechargez la page, puis recommencez.",
  final: "Un accès retiré ne change plus. Pour le rendre, ajoutez de nouveau la personne.",
  status:
    "Seul « Accès retiré » peut être choisi : le reste suit les dates et le lien envoyé. Si vous n’avez pas touché à l’état, il a changé entre-temps : rechargez la page.",
  dates: "La fin doit être après le début.",
  email: "L’adresse ne change plus une fois l’accès ouvert.",
  opened: "Cet accès n’attend pas de lien : il est déjà ouvert, ou terminé.",
  duplicate:
    "Cette personne a déjà une invitation ou un accès ouvert à ce cours. Modifiez-le plutôt que d’en ajouter un.",
} as const;

const refuse = (message: string, status = 400) => new APIError(message, status, undefined, true);

const toDate = (value: string | null | undefined): Date | null =>
  value === null || value === undefined ? null : new Date(value);

const idOf = (relation: number | { id: number } | null | undefined): number | null =>
  typeof relation === "object" ? (relation?.id ?? null) : (relation ?? null);

type Draft = Partial<Enrollment> & { resendLink?: boolean | null };

async function refuseDuplicate(
  req: PayloadRequest,
  next: { id: number | undefined; email: string; course: number; learner: number | null },
): Promise<void> {
  const samePerson: Where[] = [{ email: { equals: next.email } }];
  if (next.learner !== null) {
    samePerson.push({ learner: { equals: next.learner } });
  }
  const { totalDocs } = await req.payload.count({
    collection: "enrollments",
    where: {
      and: [
        { course: { equals: next.course } },
        { status: { in: ["invited", "active"] } },
        { or: samePerson },
        ...(next.id === undefined ? [] : [{ id: { not_equals: next.id } }]),
      ],
    },
    overrideAccess: true, // an integrity rule; two at the same moment are stopped by the indexes
    req,
  });
  if (totalDocs > 0) {
    throw refuse(ENROLLMENT_MESSAGES.duplicate);
  }
}

export const applyEnrollmentRules: CollectionBeforeChangeHook<Enrollment> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const now = new Date();
  const byPerson = req.user !== null;
  const next = { ...data } as Draft;
  next.email = (next.email ?? originalDoc?.email ?? "").trim().toLowerCase();

  let stored: Enrollment | null = null;
  if (operation === "update" && originalDoc !== undefined) {
    stored = await lockEnrollment(req, originalDoc.id);
    // Payload read the document before the lock, and writes back all of it.
    if (stored === null || stored.updatedAt !== originalDoc.updatedAt) {
      throw refuse(ENROLLMENT_MESSAGES.changed, 409);
    }
    if (stored.status === "withdrawn") {
      throw refuse(ENROLLMENT_MESSAGES.final);
    }
    if (next.status === "withdrawn") {
      // Nothing else changes with it, and the link stops working.
      return { ...stored, status: "withdrawn", tokenHash: null, linkExpiresAt: null };
    }
    if (byPerson && next.status !== undefined && next.status !== stored.status) {
      throw refuse(ENROLLMENT_MESSAGES.status);
    }
  }

  const startsAt = toDate(next.startsAt ?? stored?.startsAt) ?? now;
  const endsAt = toDate(next.endsAt === undefined ? stored?.endsAt : next.endsAt);
  if (endsAt !== null && endsAt <= startsAt) {
    throw refuse(ENROLLMENT_MESSAGES.dates);
  }
  const claimedAt = next.claimedAt ?? stored?.claimedAt ?? null;
  const learner = idOf(next.learner === undefined ? stored?.learner : next.learner);
  const status = stateAt(
    { endsAt, claimed: claimedAt !== null, hasLearner: learner !== null },
    now,
  );

  if (byPerson) {
    const newAddress = next.email !== stored?.email;
    if (newAddress && stored !== null && stored.claimedAt) {
      throw refuse(ENROLLMENT_MESSAGES.email);
    }
    if (next.resendLink === true && status !== "invited") {
      throw refuse(ENROLLMENT_MESSAGES.opened);
    }
    const reopened = stored !== null && stored.status === "ended" && status !== "ended";
    // Creating, correcting the address, sending again: all promise an email, which a closed switch would swallow.
    if (
      (newAddress || reopened || next.resendLink === true) &&
      status === "invited" &&
      !(await onlineCoursesOpen(req))
    ) {
      throw refuse(ENROLLMENT_MESSAGES.closed);
    }
    if (newAddress || reopened) {
      await refuseDuplicate(req, {
        id: stored?.id,
        email: next.email,
        course: idOf(next.course ?? stored?.course) ?? 0,
        learner,
      });
    }
  }
  return {
    ...next,
    startsAt: startsAt.toISOString(),
    status,
    // A link sent to the wrong address must stop at once, before the new one leaves.
    ...(stored !== null && next.email !== stored.email
      ? { tokenHash: null, linkExpiresAt: null }
      : {}),
  };
};

/** Whoever is invited gets a link: when added, at a new address, when an ended invitation is extended, or on request. */
export const sendInvitation: CollectionAfterChangeHook<Enrollment> = async ({
  data,
  doc,
  operation,
  previousDoc,
  req,
}) => {
  const asked =
    operation === "create" ||
    previousDoc.status !== "invited" ||
    previousDoc.email !== doc.email ||
    (data as Draft).resendLink === true;
  if (doc.status === "invited" && asked) {
    await queueCourseInvitation(req, doc.id);
  }
  return doc;
};
