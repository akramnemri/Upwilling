import { createHash } from "node:crypto";

import { strToU8, zipSync } from "fflate";

import type { LessonContent } from "../markdown/format";
import { lessonToMarkdown } from "../markdown/lesson-to-markdown";
import { usedFileIds } from "../used-files";

/** A published course, without anything about people: this type is what an export may contain (Task 8.5). */
export type PublishedCourse = {
  readonly id: number;
  readonly title: string;
  readonly summary: string;
  readonly modules: readonly {
    readonly title: string;
    readonly lessons: readonly { readonly title: string; readonly content: LessonContent }[];
  }[];
  readonly files: readonly {
    readonly id: number;
    readonly name: string;
    readonly type: string;
    readonly bytes: number;
  }[];
};

/** Path in the archive and text. */
export type ExportedFile = readonly [path: string, text: string];

/**
 * A course as Markdown: `cours.md` (summary, table of contents, list of files), one file per lesson in one folder per
 * module, and `fichiers.json`, the same list of files for programs. The files themselves are not copied.
 */
export function courseFolder(course: PublishedCourse): ExportedFile[] {
  const folder = `${fileSafe(course.title)}-${course.id}`;
  const names = new Map(course.files.map(({ id, name }) => [id, name]));
  const usedBy = new Map<number, string[]>();
  const problems: string[] = [];
  const contents: string[] = [];
  const lessons = course.modules.flatMap((part, partIndex) => {
    const partFolder = `${numbered(partIndex)}-${fileSafe(part.title)}`;
    contents.push(`${contents.length === 0 ? "" : "\n"}### ${oneLine(part.title)}\n`);
    return part.lessons.map((lesson, index): ExportedFile => {
      const path = `${partFolder}/${numbered(index)}-${fileSafe(lesson.title)}.md`;
      const exported = lessonToMarkdown({
        title: lesson.title,
        content: lesson.content,
        header: { cours: course.title, module: part.title, ordre: index + 1 },
        fileName: (id) => names.get(id),
        rootPath: "../",
      });
      problems.push(...new Set(exported.problems.map((problem) => `${path} : ${problem}`)));
      usedFileIds(lesson.content).forEach((id) =>
        usedBy.set(id, [...(usedBy.get(id) ?? []), path]),
      );
      contents.push(`${index + 1}. [${oneLine(lesson.title)}](${path})`);
      return [`${folder}/${path}`, exported.markdown];
    });
  });
  const files = course.files
    .map(({ id, name, type, bytes }) => ({ name, type, bytes, lessons: usedBy.get(id) ?? [] }))
    .filter((file) => file.lessons.length > 0)
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const overview = [
    `# ${oneLine(course.title)}`,
    ...(course.summary === "" ? [] : [escaped(course.summary)]),
    "## Sommaire",
    contents.join("\n"),
    "## Fichiers",
    files.length === 0
      ? "Aucun."
      : `Non compris dans l’export : à placer dans un dossier \`fichiers\`, à côté de cette page.\n\n${files
          .map(({ name, bytes }) => `- ${escaped(name)} (${Math.ceil(bytes / 1024)} Ko)`)
          .join("\n")}`,
    ...(problems.length === 0
      ? []
      : ["## À vérifier", problems.map((problem) => `- ${escaped(problem)}`).join("\n")]),
  ].join("\n\n");
  return [
    [`${folder}/cours.md`, `${overview}\n`],
    [`${folder}/fichiers.json`, `${JSON.stringify(files, null, 2)}\n`],
    ...lessons,
  ];
}

/** Any date does: a fixed one gives the same archive for the same courses. */
const ARCHIVE_DATE = new Date("2026-01-01T12:00:00Z");

export function archive(files: readonly ExportedFile[]): Uint8Array {
  return zipSync(Object.fromEntries(files.map(([path, text]) => [path, strToU8(text)])), {
    mtime: ARCHIVE_DATE,
  });
}

/** Tells whether the courses changed since an export. Of the texts: a new version of the library may zip differently. */
export const fingerprint = (files: readonly ExportedFile[]): string =>
  createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 12);

const numbered = (index: number) => String(index + 1).padStart(2, "0");

/** A short name every system accepts. The number before or after it makes it unique. */
export const fileSafe = (title: string): string =>
  title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z\d]+/g, "-")
    .slice(0, 50)
    .replace(/^-|-$/g, "") || "sans-titre";

/** Text in a line of our own Markdown. */
const escaped = (text: string) => text.replace(/[\\`*_[\]<>#|]/g, String.raw`\$&`);
const oneLine = (text: string) => escaped(text.replace(/\s+/g, " ").trim());
