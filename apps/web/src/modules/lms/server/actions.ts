"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { GENERIC_ERROR_MESSAGE, normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { FEATURE_COPY } from "../../core";
import {
  currentUser,
  forgetReturnPath,
  hitRateLimit,
  overLimit,
  RATE_LIMITED_MESSAGE,
  RATE_LIMITS,
  returnAfterLogin,
} from "../../core/server";
import { CLAIM_PATH, courseHref, COURSES_PATH, OPENED_PARAM } from "../enrollments/definitions";
import { claimEnrollment, type ClaimResult } from "../services/claim-enrollment";
import { setLessonDone } from "../services/lesson-progress";
import { requireLmsSite } from "../services/lms-site";
import { forgetPendingLink, pendingLink } from "./pending-link";

export type ClaimState = { status: "idle" } | { status: "error"; message: string };

const REFUSALS: Readonly<Record<Extract<ClaimResult, { ok: false }>["reason"], string>> = {
  closed: FEATURE_COPY.onlineCourses.offMessage,
  invalid:
    "Ce lien n’est plus valable, ou a déjà servi. Si vous avez reçu plusieurs e-mails, utilisez le plus récent. Sinon, demandez un nouveau lien à l’académie.",
  expired: "Ce lien a expiré. Demandez-en un nouveau à l’académie.",
  otherAddress:
    "Ce lien a été envoyé à une autre adresse que celle de votre compte. Déconnectez-vous depuis « Mon compte », puis connectez-vous avec l’adresse qui a reçu l’e-mail, ou créez un compte avec elle.",
  alreadyFollowing: "Vous suivez déjà ce cours. Ce lien n’a pas servi.",
};

/**
 * Opens the access of the personal link kept in the cookie, then leads to the course. A button, never the visit itself: mail scanners
 * open links.
 */
export async function claimCourseAction(): Promise<ClaimState> {
  await requireLmsSite();
  let next: string;
  try {
    if (await overLimit(RATE_LIMITS.courseAccess)) {
      return { status: "error", message: RATE_LIMITED_MESSAGE };
    }
    const payload = await getPayloadClient();
    const user = await currentUser(payload);
    if (user === null) {
      await returnAfterLogin(CLAIM_PATH);
      return {
        status: "error",
        message: "Votre session a pris fin. Connectez-vous de nouveau : votre lien est gardé.",
      };
    }
    const result = await claimEnrollment(payload, user, (await pendingLink()) ?? "");
    if (!result.ok) {
      // The link itself stays: without it, the page would show « Lien incomplet » in place of the reason.
      await (result.reason === "otherAddress" ? returnAfterLogin(CLAIM_PATH) : forgetReturnPath());
      return { status: "error", message: REFUSALS[result.reason] };
    }
    await forgetPendingLink();
    const page = result.startsAt > new Date() ? COURSES_PATH : courseHref(result.courseId);
    next = `${page}?${OPENED_PARAM}=1`;
  } catch (error) {
    getLogger().error(
      { operation: "lms.claimCourse", err: normalizeError(error) },
      "opening an access to a course failed",
    );
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }
  // Outside the try: redirect() works by throwing.
  redirect(next);
}

export type LessonDoneState = { status: "idle" } | { status: "error"; message: string };

/** « Marquer comme terminée », and back. The form says the wanted state, so sending it twice changes nothing. */
export async function setLessonDoneAction(
  _previous: LessonDoneState,
  formData: FormData,
): Promise<LessonDoneState> {
  await requireLmsSite();
  try {
    const payload = await getPayloadClient();
    const user = await currentUser(payload);
    if (user === null) {
      return {
        status: "error",
        message: "Votre session a pris fin. Connectez-vous de nouveau, puis recommencez.",
      };
    }
    const { allowed } = await hitRateLimit(payload, RATE_LIMITS.lessonProgress, String(user.id));
    if (!allowed) {
      return { status: "error", message: RATE_LIMITED_MESSAGE };
    }
    const lesson = formData.get("lesson");
    const done = formData.get("done");
    if (typeof lesson !== "string" || (done !== "1" && done !== "0")) {
      return { status: "error", message: GENERIC_ERROR_MESSAGE };
    }
    if (!(await setLessonDone(payload, user, lesson, done === "1"))) {
      return {
        status: "error",
        message:
          "Cette leçon n’est plus accessible : votre accès a pris fin, ou elle a été retirée. Rien n’a été enregistré.",
      };
    }
  } catch (error) {
    getLogger().error(
      { operation: "lms.setLessonDone", err: normalizeError(error) },
      "saving the progress of a lesson failed",
    );
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }
  // The page and the ones the browser kept show the new progress.
  refresh();
  return { status: "idle" };
}
