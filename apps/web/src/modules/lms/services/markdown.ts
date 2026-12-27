import {
  convertLexicalToMarkdown,
  convertMarkdownToLexical,
  editorConfigFactory,
} from "@payloadcms/richtext-lexical";
import type { Payload } from "payload";

import type { Lesson } from "../../../payload-types";

function lessonEditorConfig(payload: Payload) {
  const field = payload.collections.lessons.config.fields.find(
    (candidate) => "name" in candidate && candidate.name === "content",
  );
  if (field?.type !== "richText") {
    throw new Error("lessons.content must be a rich text field");
  }
  return editorConfigFactory.fromField({ field: field });
}

export type ImportedLesson = { title: string; content: Lesson["content"]; warnings: string[] };

/** Markdown to lesson content. The first `# heading` is the title. Anything dropped is reported, never silent. */
export function lessonFromMarkdown(payload: Payload, markdown: string): ImportedLesson {
  const text = markdown
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .trim();
  const heading = /^# +(.+)\n*/.exec(text);
  if (heading?.[1] === undefined) {
    throw new Error("The file must start with a level 1 heading: it becomes the lesson title.");
  }
  const body = text.slice(heading[0].length);
  const prose = body.replace(/```[\s\S]*?```/g, "");
  const warnings: string[] = [];
  if (/!\[[^\]]*\]\([^)]+\)/.test(prose)) {
    warnings.push("images are not imported");
  }
  if (/^\|.+\|\s*$/m.test(prose)) {
    warnings.push("tables are not imported as tables");
  }
  if (/^#{4,} /m.test(prose)) {
    warnings.push("headings below level 3 are not supported");
  }
  const content = convertMarkdownToLexical({
    editorConfig: lessonEditorConfig(payload),
    markdown: body,
  });
  return { title: heading[1].trim(), content: content, warnings };
}

export function lessonToMarkdown(
  payload: Payload,
  lesson: Pick<Lesson, "title" | "content">,
): string {
  const body = convertLexicalToMarkdown({
    data: lesson.content,
    editorConfig: lessonEditorConfig(payload),
  });
  return `# ${lesson.title}\n\n${body}\n`;
}
