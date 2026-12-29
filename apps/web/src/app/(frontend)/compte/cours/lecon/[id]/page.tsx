import { Breadcrumbs, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { normalizeError } from "../../../../../../lib/errors";
import { getLogger } from "../../../../../../lib/logger";
import { getPayloadClient } from "../../../../../../lib/payload-client";
import { ACCOUNT_PATHS, currentUser } from "../../../../../../modules/core/server";
import { courseFileHref, courseHref, COURSES_PATH } from "../../../../../../modules/lms";
import {
  CourseOutline,
  findLessonPage,
  LessonContent,
  LessonDoneForm,
  LessonNavigation,
  recordOpening,
  requireLmsSite,
} from "../../../../../../modules/lms/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../../../account-shell";

// Personal: rendered per request, the access is checked each time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Leçon", robots: ACCOUNT_ROBOTS };

type Props = Readonly<{ params: Promise<{ id: string }> }>;

/**
 * One lesson and the way around it, for the person who follows its course; 404 for everybody else (Tasks 8.2, 8.3). Showing it
 * remembers it for « Reprendre ». No `loading.tsx` above this page: Next.js would then render it for links merely on screen.
 */
export default async function LessonPage({ params }: Props) {
  const tenant = await requireLmsSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const page = await findLessonPage(payload, user, (await params).id);
  if (page === null) {
    notFound();
  }
  const { lesson, course, place } = page;
  await recordOpening(payload, user.id, lesson.id).catch((error: unknown) => {
    // Reading matters more than remembering it.
    getLogger().error(
      { operation: "lms.recordOpening", err: normalizeError(error) },
      "remembering the last lesson opened failed",
    );
  });
  return (
    <AccountShell tenant={tenant} title={lesson.title}>
      <Breadcrumbs
        label="Fil d’Ariane"
        items={[
          { label: "Mes formations", href: COURSES_PATH },
          { label: course.title, href: courseHref(course.id) },
        ]}
        current={lesson.title}
      />
      {place !== null && (
        <Text tone="muted">
          Leçon {place.number} sur {course.progress.total}
        </Text>
      )}
      <LessonContent content={lesson.content} hrefOf={(file) => courseFileHref(file.id)} />
      {place !== null && (
        <>
          <LessonDoneForm lessonId={lesson.id} done={place.done} />
          <LessonNavigation previous={place.previous} next={place.next} />
        </>
      )}
      {/* Closed by default, so that a phone shows the lesson first. */}
      <details>
        <summary className="cursor-pointer rounded-sm py-2 font-semibold focus-visible:focus-ring">
          Programme du cours
        </summary>
        <div className="pt-4">
          <CourseOutline modules={course.modules} level={2} current={lesson.id} />
        </div>
      </details>
    </AccountShell>
  );
}
