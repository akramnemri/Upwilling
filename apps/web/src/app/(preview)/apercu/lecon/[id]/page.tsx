import { Alert, Container, Heading, Section, Text } from "@upwilling/design-system/react";
import { notFound } from "next/navigation";

import { LessonContent } from "../../../../../modules/lms/server";
import { requestedLessonPreview } from "../../../lesson-preview-request";

/**
 * The latest draft of a lesson, opened from the admin (Task 8.1). The content is what learners will see; the page
 * around it comes with the learner space (Task 8.3).
 */
export default async function LessonPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const preview = await requestedLessonPreview((await params).id);
  if (preview === null) {
    notFound();
  }
  const { lesson, moduleTitle, courseTitle } = preview;
  const place = [courseTitle, moduleTitle].filter((title) => title !== null).join(" › ");
  return (
    <main>
      <Section spacing="lg" aria-labelledby="titre-lecon">
        <Container width="prose" className="flex flex-col gap-6">
          <Alert tone="info" title="Aperçu">
            <p>
              Dernière version enregistrée. Enregistrez la leçon, puis rechargez cette page pour
              voir vos changements.
            </p>
          </Alert>
          {place !== "" && <Text tone="muted">{place}</Text>}
          <Heading level={1} id="titre-lecon" size="4xl">
            {lesson.title}
          </Heading>
          {/* The admin's own address for the file, behind the same access rules as this page. */}
          <LessonContent content={lesson.content} hrefOf={(file) => file.url ?? null} />
        </Container>
      </Section>
    </main>
  );
}
