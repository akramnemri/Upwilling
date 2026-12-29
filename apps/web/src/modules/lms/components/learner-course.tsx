import { Badge, Heading, Link, Stack, Text } from "@upwilling/design-system/react";

import { lessonHref } from "../enrollments/definitions";
import type { OutlineLesson, OutlineModule, Progress } from "../learner/rules";

/** What the pages of the learner space share (Task 8.3). */

/** « 2 leçons terminées sur 5 (40 %) », with a bar. */
export function CourseProgress({ progress }: Readonly<{ progress: Progress }>) {
  const { done, total, percent } = progress;
  if (total === 0) {
    return <Text>Aucune leçon n’est en ligne pour le moment.</Text>;
  }
  return (
    <Stack gap="2">
      <Text>
        {done < 2 ? `${String(done)} leçon terminée` : `${String(done)} leçons terminées`} sur{" "}
        {total} ({percent} %)
      </Text>
      {/* The sentence above says it all: the bar is for the eyes only. */}
      <progress
        value={done}
        max={total}
        aria-hidden="true"
        className="h-2 w-full appearance-none overflow-hidden rounded-full border-0 bg-border [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-border [&::-webkit-progress-value]:bg-primary"
      />
    </Stack>
  );
}

/** Modules and lessons in order, what is done, where the reader is. */
export function CourseOutline({
  modules,
  level,
  current,
}: Readonly<{ modules: readonly OutlineModule[]; level: 2 | 3; current?: number }>) {
  return (
    <ol className="flex flex-col gap-6">
      {modules.map((part) => (
        <li key={part.id} className="flex flex-col gap-3">
          <Heading level={level} size="lg">
            {part.title}
          </Heading>
          <ol className="flex flex-col gap-3">
            {part.lessons.map((lesson) => (
              <li key={lesson.id} className="flex flex-wrap items-center gap-2">
                {lesson.id === current ? (
                  <span aria-current="page" className="font-semibold">
                    {lesson.title}
                  </span>
                ) : (
                  <Link href={lessonHref(lesson.id)}>{lesson.title}</Link>
                )}
                {lesson.done && <Badge tone="success">Terminée</Badge>}
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ol>
  );
}

export function LessonNavigation({
  previous,
  next,
}: Readonly<{ previous: OutlineLesson | null; next: OutlineLesson | null }>) {
  if (previous === null && next === null) {
    return null;
  }
  return (
    <nav aria-label="Leçons voisines" className="flex flex-col gap-3">
      {next !== null && (
        <Text>
          Leçon suivante : <Link href={lessonHref(next.id)}>{next.title}</Link>
        </Text>
      )}
      {previous !== null && (
        <Text>
          Leçon précédente : <Link href={lessonHref(previous.id)}>{previous.title}</Link>
        </Text>
      )}
    </nav>
  );
}
