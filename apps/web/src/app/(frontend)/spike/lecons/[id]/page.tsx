import {
  Alert,
  Container,
  Heading,
  Section,
  Stack,
  SubmitButton,
  Text,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getPayloadClient } from "../../../../../lib/payload-client";
import { SiteLayout } from "../../../../../modules/content";
import { ACCOUNT_PATHS, currentUser, requireSite } from "../../../../../modules/core/server";
import {
  completeLessonAction,
  findLessonFor,
  isLessonComplete,
  LessonContent,
} from "../../../../../modules/lms/server";

// Personal: access depends on the logged-in account.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Leçon", robots: { index: false, follow: false } };

/** Bare learner page of the Essai 5 spike: proves access and progress, not the design (Task 8.3). */
export default async function LessonPage({ params }: { params: Promise<{ id: string }> }) {
  const tenant = await requireSite();
  if (tenant !== "upwilling") {
    notFound();
  }
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const id = Number((await params).id);
  const lesson = Number.isSafeInteger(id) ? await findLessonFor(payload, user, id) : null;
  if (lesson === null) {
    notFound(); // same answer for "does not exist" and "not enrolled"
  }
  const complete = await isLessonComplete(payload, user, lesson.id);

  return (
    <SiteLayout tenant={tenant}>
      <Section spacing="lg" aria-labelledby="titre-lecon">
        <Container width="prose" className="flex flex-col gap-6">
          {typeof lesson.course === "object" && lesson.course !== null && (
            <Text>{lesson.course.title}</Text>
          )}
          <Heading level={1} id="titre-lecon" size="5xl">
            {lesson.title}
          </Heading>
          <LessonContent content={lesson.content} />
          {complete ? (
            <Alert tone="success" title="Leçon terminée" />
          ) : (
            <form action={completeLessonAction}>
              <input type="hidden" name="lesson" value={lesson.id} />
              <Stack gap="4" align="start">
                <SubmitButton pendingLabel="Enregistrement en cours">
                  Marquer comme terminée
                </SubmitButton>
              </Stack>
            </form>
          )}
        </Container>
      </Section>
    </SiteLayout>
  );
}
