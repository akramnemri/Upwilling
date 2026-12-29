import type { Lesson, News } from "../payload-types";

/**
 * Formatted text of the sample content, in the shape Payload's editor stores. Inside a sentence, `**bold**`,
 * `*italic*` and `` `code` `` are understood; nothing else is.
 */
type RichText = News["content"];
type RichTextNode = RichText["root"]["children"][number];

const BOLD = 1;
const ITALIC = 2;
const CODE = 16;

const element = { format: "" as const, indent: 0, version: 1, direction: "ltr" as const };

const textNode = (text: string, format: number) => ({
  type: "text",
  text,
  format,
  style: "",
  mode: "normal",
  detail: 0,
  version: 1,
});

function inline(sentence: string) {
  return sentence
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/)
    .filter((part) => part !== "")
    .map((part) => {
      if (part.startsWith("**")) {
        return textNode(part.slice(2, -2), BOLD);
      }
      if (part.startsWith("*")) {
        return textNode(part.slice(1, -1), ITALIC);
      }
      return part.startsWith("`") ? textNode(part.slice(1, -1), CODE) : textNode(part, 0);
    });
}

export const p = (sentence: string): RichTextNode => ({
  ...element,
  type: "paragraph",
  textFormat: 0,
  textStyle: "",
  children: inline(sentence),
});

const heading =
  (tag: "h2" | "h3") =>
  (title: string): RichTextNode => ({ ...element, type: "heading", tag, children: inline(title) });
export const h2 = heading("h2");
export const h3 = heading("h3");

const list =
  (listType: "bullet" | "number", tag: "ul" | "ol") =>
  (...items: string[]): RichTextNode => ({
    ...element,
    type: "list",
    listType,
    tag,
    start: 1,
    children: items.map((item, index) => ({
      ...element,
      type: "listitem",
      value: index + 1,
      children: inline(item),
    })),
  });
export const ul = list("bullet", "ul");
export const ol = list("number", "ol");

export const richText = (...children: RichTextNode[]): RichText => ({
  root: { ...element, type: "root", children },
});

let blocks = 0;
/** A block of a lesson (modules/lms/lesson-editor.ts). */
export function lessonBlock(
  blockType: "code" | "callout" | "figure" | "resource",
  fields: Record<string, unknown>,
): Lesson["content"]["root"]["children"][number] {
  blocks += 1;
  return {
    type: "block",
    version: 2,
    format: "",
    fields: { id: `sample-${blocks}`, blockName: "", blockType, ...fields },
  };
}

const NO_BREAK = "\u00a0";
/** Read by the programme, never by a visitor. */
const NOT_PROSE = new Set(["href", "slug", "code", "filename", "blockType", "type", "url"]);

const spaces = (text: string): string =>
  text
    .replaceAll("« ", `«${NO_BREAK}`)
    .replaceAll(/ ([»:;!?%€])/g, `${NO_BREAK}$1`)
    .replaceAll(/(\d) (\d{3}|ans?|jours?|heures?|mois|minutes?)\b/g, `$1${NO_BREAK}$2`);

/** French typography, on every text of a document: no line starts with « : », « ? » or a closing quotation mark. */
export function typography<T>(value: T): T {
  if (typeof value === "string") {
    return spaces(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((entry: unknown) => typography(entry)) as T;
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  // Inline code is copied and pasted by the reader: left alone.
  const isCode = (value as { format?: unknown }).format === CODE;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]: [string, unknown]) => [
      key,
      NOT_PROSE.has(key) || isCode ? entry : typography(entry),
    ]),
  ) as T;
}
