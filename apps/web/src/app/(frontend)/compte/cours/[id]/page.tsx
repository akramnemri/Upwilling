import {
  Alert,
  Breadcrumbs,
  ButtonLink,
  Heading,
  Link,
  Stack,
  Text,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getPayloadClient } from "../../../../../lib/payload-client";
import { formatMoment } from "../../../../../modules/catalog";
import { ACCOUNT_PATHS, currentUser } from "../../../../../modules/core/server";
import { formatFileSize } from "../../../../../modules/documents";
import {
  courseFileHref,
  COURSES_PATH,
  lessonHref,
  OPENED_PARAM,
  type Resume,
} from "../../../../../modules/lms";
import {
  CourseOutline,
  CourseProgress,
  findCourseMaterials,
  findFollowedCourse,
  requireLmsSite,
  type CourseMaterial,
} from "../../../../../modules/lms/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../../account-shell";

// Personal: rendered per request, the access is checked each time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mon cours", robots: ACCOUNT_ROBOTS };

type Props = Readonly<{
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

const RESUME_LABELS: Readonly<Record<Resume["kind"], string>> = {
  start: "Commencer",
  continue: "Reprendre",
  again: "Revoir depuis le début",
};

/** A course the person follows (Task 8.3): where they are, its lessons, its files. 404 without access. */
export default async function CoursePage({ params, searchParams }: Props) {
  const tenant = await requireLmsSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const course = await findFollowedCourse(payload, user, (await params).id);
  if (course === null) {
    notFound();
  }
  const materials = await findCourseMaterials(payload, user, course);
  const { resume, progress } = course;
  return (
    <AccountShell tenant={tenant} title={course.title}>
      <Breadcrumbs
        label="Fil d’Ariane"
        items={[{ label: "Mes formations", href: COURSES_PATH }]}
        current={course.title}
      />
      {(await searchParams)[OPENED_PARAM] !== undefined && (
        <Alert tone="success" title="Votre accès est ouvert">
          Vous retrouverez ce cours dans « Mes formations », depuis votre compte.
        </Alert>
      )}
      {course.summary !== null && <Text className="whitespace-pre-line">{course.summary}</Text>}
      {course.endsAt !== null && (
        <Text>Accès ouvert jusqu’au {formatMoment(course.endsAt)} (heure de Paris).</Text>
      )}
      <CourseProgress progress={progress} />
      {progress.finished && (
        <Alert tone="success" title="Vous avez terminé ce cours">
          Les leçons restent disponibles tant que votre accès est ouvert.
        </Alert>
      )}
      {resume !== null && (
        <Stack gap="2" align="start">
          <ButtonLink href={lessonHref(resume.lesson.id)}>{RESUME_LABELS[resume.kind]}</ButtonLink>
          <Text size="sm" tone="muted">
            Leçon : {resume.lesson.title}
          </Text>
        </Stack>
      )}
      {course.modules.length > 0 && (
        <Stack as="section" gap="4">
          <Heading level={2}>Programme</Heading>
          <CourseOutline modules={course.modules} level={3} />
        </Stack>
      )}
      {materials.length > 0 && <Materials materials={materials} />}
    </AccountShell>
  );
}

function Materials({ materials }: Readonly<{ materials: readonly CourseMaterial[] }>) {
  return (
    <Stack as="section" gap="4">
      <Heading level={2}>Documents du cours</Heading>
      <ul className="flex flex-col gap-4">
        {materials.map(({ id, label, filename, size, lesson }) => (
          <li key={id}>
            <Text>
              {/* Not the design system's link: next/link would prefetch the private file. */}
              <a
                href={courseFileHref(id)}
                download
                className="rounded-sm text-primary underline underline-offset-4 focus-visible:focus-ring"
              >
                {label}
              </a>{" "}
              ({filename.split(".").at(-1)?.toUpperCase()}, {formatFileSize(size)})
            </Text>
            <Text size="sm" tone="muted">
              Leçon : <Link href={lessonHref(lesson.id)}>{lesson.title}</Link>
            </Text>
          </li>
        ))}
      </ul>
    </Stack>
  );
}
