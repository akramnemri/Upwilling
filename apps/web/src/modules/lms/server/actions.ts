"use server";

import { GENERIC_ERROR_MESSAGE, normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { formatMoment } from "../../catalog";
import { FEATURE_COPY } from "../../core";
import { currentUser, overLimit, RATE_LIMITED_MESSAGE, RATE_LIMITS } from "../../core/server";
import { claimEnrollment, type ClaimResult } from "../services/claim-enrollment";
import { requireLmsSite } from "../services/lms-site";

export type ClaimState =
  | { status: "idle" }
  | { status: "opened"; course: string; period: string }
  | { status: "error"; message: string };

const REFUSALS: Readonly<Record<Extract<ClaimResult, { ok: false }>["reason"], string>> = {
  closed: FEATURE_COPY.onlineCourses.offMessage,
  invalid:
    "Ce lien n’est plus valable, ou a déjà servi. Si vous avez reçu plusieurs e-mails, utilisez le plus récent. Sinon, demandez un nouveau lien à l’académie.",
  expired: "Ce lien a expiré. Demandez-en un nouveau à l’académie.",
  otherAddress:
    "Ce lien a été envoyé à une autre adresse que celle de votre compte. Déconnectez-vous, puis connectez-vous avec l’adresse qui a reçu l’e-mail, ou créez un compte avec elle.",
  alreadyFollowing: "Vous suivez déjà ce cours. Ce lien n’a pas servi.",
};

/** Opens the access of a personal link. A button, never the visit itself: mail scanners open links. */
export async function claimCourseAction(
  _previous: ClaimState,
  formData: FormData,
): Promise<ClaimState> {
  await requireLmsSite();
  try {
    if (await overLimit(RATE_LIMITS.courseAccess)) {
      return { status: "error", message: RATE_LIMITED_MESSAGE };
    }
    const payload = await getPayloadClient();
    const user = await currentUser(payload);
    if (user === null) {
      return {
        status: "error",
        message: "Votre session a pris fin. Connectez-vous, puis ouvrez de nouveau le lien reçu.",
      };
    }
    const token = formData.get("token");
    const result = await claimEnrollment(payload, user, typeof token === "string" ? token : "");
    if (!result.ok) {
      return { status: "error", message: REFUSALS[result.reason] };
    }
    const start =
      result.startsAt > new Date() ? ` à partir du ${formatMoment(result.startsAt)}` : "";
    const end = result.endsAt === null ? "" : ` jusqu’au ${formatMoment(result.endsAt)}`;
    return {
      status: "opened",
      course: result.course,
      period: start === "" && end === "" ? "" : `Vous pouvez le suivre${start}${end}.`,
    };
  } catch (error) {
    getLogger().error(
      { operation: "lms.claimCourse", err: normalizeError(error) },
      "opening an access to a course failed",
    );
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }
}
