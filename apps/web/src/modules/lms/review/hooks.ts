import type {
  CollectionAfterChangeHook,
  CollectionAfterReadHook,
  CollectionBeforeDeleteHook,
  CollectionBeforeOperationHook,
  CollectionBeforeValidateHook,
  PayloadRequest,
} from "payload";

import type { Course, CourseReview } from "../../../payload-types";
import { lmsUser } from "../access";
import { idOf, refuse, requireCourse, savedOrStored } from "../hooks";
import { queueReviewEmails } from "../tasks/queue-review-email";
import { courseGaps, refuseIncomplete } from "./completeness";
import { courseReview, lockCourse, recordStep, type ReviewStep } from "./course-review";
import type { ReviewKind, ReviewState } from "./definitions";

export const REVIEW_MESSAGES = {
  frozen:
    "Ce cours est en relecture : il ne peut pas être modifié. Pour le corriger, ouvrez le cours et choisissez « Reprendre la préparation ».",
  notSubmitted:
    "Ce cours n’a pas été envoyé en relecture depuis les derniers changements de son formateur ou de sa formatrice. Choisissez d’abord « Envoyer en relecture » en bas du cours, relisez-le, puis publiez-le.",
  changed:
    "Ce cours a changé depuis que vous l’avez ouvert, ou il a été publié depuis la liste. Ouvrez-le de nouveau, relisez-le, puis publiez-le.",
  noTrainer: "Ce cours n’a pas de formateur ni de formatrice : publiez-le directement.",
  step: "Cette action n’est plus possible : l’état du cours a changé. Rechargez la page.",
  message: "Écrivez un message.",
  lesson: "Cette leçon n’est pas dans ce cours.",
  kind: "Cette action n’existe pas.",
} as const;

/** What a submitted course holds does not change under the reader's eyes; what is online was submitted first. */
async function beforeTrainerChange(
  req: PayloadRequest,
  courseId: number | undefined,
): Promise<void> {
  if (courseId === undefined || (await lmsUser(req))?.kind !== "trainer") {
    return;
  }
  await lockCourse(req, courseId);
  const { step } = await courseReview(req, courseId);
  if (step?.kind === "submitted") {
    throw refuse(REVIEW_MESSAGES.frozen, 409);
  }
  if (step?.kind === "published") {
    await recordStep(req, courseId, "resumed", "trainer");
  }
}

/** After the hooks that check the course. A course being created has no id, and nothing to protect. */
export const trainerChangesCourse: CollectionBeforeValidateHook<Course> = async ({
  data,
  originalDoc,
  req,
}) => {
  await beforeTrainerChange(req, originalDoc?.id);
  return data;
};

export const trainerChangesPart: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  await beforeTrainerChange(req, savedOrStored("course", data, originalDoc));
  return data;
};

export const trainerDeletesPart =
  (collection: "modules" | "lessons"): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    const part = await req.payload.findByID({
      collection,
      id,
      select: { course: true },
      depth: 0,
      overrideAccess: true, // the delete rule already checked the course
      req,
    });
    await beforeTrainerChange(req, idOf(part.course));
  };

const SENT_ROUND = "lmsSentReviewRound";

/** `reviewRound` as sent: Payload fills a missing value with the stored one before the other hooks. */
export const rememberReviewRound: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (operation === "update") {
    req.context[SENT_ROUND] = (args as { data?: { reviewRound?: unknown } }).data?.reviewRound;
  }
  return args;
};

/**
 * Called while the course is being published, once its row is written, therefore locked. A course prepared by a trainer goes
 * online as submitted: the publication names the submission that was on the manager's screen. Also accepted: a course already
 * online that only the academy changed since. Scripts, without a user, act as the system.
 */
export async function requireReviewed(
  req: PayloadRequest,
  course: Course,
): Promise<ReviewStep | undefined> {
  const { step } = await courseReview(req, course.id);
  if (req.user === null || idOf(course.trainer) === undefined || step?.kind === "published") {
    return step;
  }
  if (step?.kind !== "submitted") {
    throw refuse(REVIEW_MESSAGES.notSubmitted, 409);
  }
  if (step.id !== req.context[SENT_ROUND]) {
    throw refuse(REVIEW_MESSAGES.changed, 409);
  }
  return step;
}

/** For the academy and the trainer only: a learner reading the course is told nothing of its review. */
export const showReview: CollectionAfterReadHook<Course> = async ({ doc, req }) => {
  // The content of an old version has no id.
  if (typeof doc.id !== "number" || (await lmsUser(req)) === null) {
    return doc;
  }
  const { state, step } = await courseReview(req, doc.id);
  return { ...doc, reviewState: state, reviewRound: step?.id ?? null };
};

type Step = Exclude<ReviewKind, "comment" | "published">;

/** Who may ask for each step, and from which state. « Publié » is not here: publishing the course records it. */
const STEPS: Readonly<
  Record<Step, { by: readonly ("manager" | "trainer")[]; from: readonly ReviewState[] }>
> = {
  submitted: { by: ["trainer", "manager"], from: ["draft", "changesRequested"] },
  resumed: { by: ["trainer"], from: ["submitted"] },
  changesRequested: { by: ["manager"], from: ["submitted", "published"] },
};

const isStep = (kind: unknown): kind is Step => typeof kind === "string" && kind in STEPS;

/** The person sends a course, a kind, a message and maybe a lesson. Everything else is written here, the date included. */
export const applyReviewRules: CollectionBeforeValidateHook<CourseReview> = async ({
  data,
  req,
}) => {
  const user = await lmsUser(req);
  if (data === undefined || req.user === null || user === null) {
    return data;
  }
  const course = idOf(data.course) ?? 0;
  await lockCourse(req, course);
  await requireCourse(req, course);
  const { kind } = data;
  const message = typeof data.message === "string" ? data.message.trim() : "";
  if (isStep(kind)) {
    const { state, trainer } = await courseReview(req, course);
    if (!STEPS[kind].by.includes(user.kind)) {
      throw refuse(REVIEW_MESSAGES.kind, 403);
    }
    if (trainer === null) {
      throw refuse(REVIEW_MESSAGES.noTrainer);
    }
    if (!STEPS[kind].from.includes(state)) {
      throw refuse(REVIEW_MESSAGES.step, 409);
    }
    if (kind === "submitted") {
      const gaps = (await courseGaps(req, course)).filter(({ byAcademy }) => !byAcademy);
      refuseIncomplete(gaps, "de l’envoyer");
    }
  } else if (kind !== "comment") {
    throw refuse(REVIEW_MESSAGES.kind, 403);
  }
  if (message === "" && (kind === "comment" || kind === "changesRequested")) {
    throw refuse(REVIEW_MESSAGES.message);
  }
  const lesson = idOf(data.lesson);
  if (lesson !== undefined) {
    const { totalDocs } = await req.payload.count({
      collection: "lessons",
      where: { and: [{ id: { equals: lesson } }, { course: { equals: course } }] },
      overrideAccess: true, // the course was checked above
      req,
    });
    if (totalDocs === 0) {
      throw refuse(REVIEW_MESSAGES.lesson);
    }
  }
  return {
    tenant: data.tenant ?? null,
    course,
    lesson: lesson ?? null,
    kind,
    message: message === "" ? null : message,
    side: user.kind === "trainer" ? "trainer" : "academy",
    author: user.id,
    createdAt: new Date().toISOString(),
  };
};

export const tellAboutReview: CollectionAfterChangeHook<CourseReview> = async ({ doc, req }) => {
  if (doc.kind === "changesRequested" || (doc.kind === "submitted" && doc.side === "trainer")) {
    await queueReviewEmails(req, { id: doc.id, kind: doc.kind, course: idOf(doc.course) ?? 0 });
  }
  return doc;
};

/** The name only, read each time: nothing about the person is copied here, and a deleted account leaves no name. */
export const showAuthorName: CollectionAfterReadHook<CourseReview> = async ({ doc, req }) => {
  const author = idOf(doc.author);
  if (author === undefined || req.user === null) {
    return doc;
  }
  const account = await req.payload.findByID({
    collection: "users",
    id: author,
    select: { name: true },
    depth: 0,
    disableErrors: true,
    overrideAccess: true, // whoever reads the comment may know who signed it, not their address
    req,
  });
  return { ...doc, authorName: account?.name ?? null };
};
