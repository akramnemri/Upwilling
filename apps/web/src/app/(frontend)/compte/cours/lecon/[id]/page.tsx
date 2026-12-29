import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getPayloadClient } from "../../../../../../lib/payload-client";
import { ACCOUNT_PATHS, currentUser } from "../../../../../../modules/core/server";
import { courseFileHref } from "../../../../../../modules/lms";
import {
  findFollowedLesson,
  LessonContent,
  requireLmsSite,
} from "../../../../../../modules/lms/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../../../account-shell";

// Personal: rendered per request, the access is checked each time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Leçon", robots: ACCOUNT_ROBOTS };

type Props = Readonly<{ params: Promise<{ id: string }> }>;

/** One lesson, for the person who follows its course; 404 for everybody else (Task 8.2). The way around it comes with 8.3. */
export default async function LessonPage({ params }: Props) {
  const tenant = await requireLmsSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const lesson = await findFollowedLesson(payload, user, (await params).id);
  if (lesson === null) {
    notFound();
  }
  return (
    <AccountShell tenant={tenant} title={lesson.title}>
      <LessonContent content={lesson.content} hrefOf={(file) => courseFileHref(file.id)} />
    </AccountShell>
  );
}
