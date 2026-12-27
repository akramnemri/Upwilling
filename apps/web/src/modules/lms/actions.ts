"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getPayloadClient } from "../../lib/payload-client";
import { ACCOUNT_PATHS, currentUser, requireSite } from "../core/server";
import { completeLesson } from "./services/learning";

/** « Marquer comme terminée ». The lesson id comes from the client: access is checked again by the service. */
export async function completeLessonAction(formData: FormData): Promise<void> {
  await requireSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const id = Number(formData.get("lesson"));
  if (Number.isSafeInteger(id) && (await completeLesson(payload, user, id))) {
    revalidatePath(`/spike/lecons/${String(id)}`);
  }
}
