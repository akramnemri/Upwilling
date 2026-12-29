import type { Lesson } from "../../../payload-types";
import { type CALLOUT_KINDS, CODE_LANGUAGES } from "../definitions";

/**
 * The Markdown form of a lesson (Task 8.5, ADR-041), shared by the import and the export. Standard CommonMark, so any
 * other tool reads the files; our blocks use what it already has:
 *
 * | Block     | Markdown                                                        |
 * | --------- | --------------------------------------------------------------- |
 * | code      | a fence with the language, then `title="main.c"`                |
 * | callout   | a quote starting with `[!NOTE]`, `[!TIP]` or `[!WARNING]`       |
 * | figure    | an image alone in its paragraph; its title is the caption       |
 * | video     | a link alone in its paragraph, with the title « Vidéo »         |
 * | resource  | a link to a file, alone in its paragraph                        |
 * | vlab      | a quote starting with `[!VLAB]`: the disabled placeholder       |
 */

export type LessonContent = Lesson["content"];
export type LessonNode = LessonContent["root"]["children"][number];
export type CodeLanguage = (typeof CODE_LANGUAGES)[number]["value"];
export type CalloutKind = (typeof CALLOUT_KINDS)[number]["value"];

/** Lexical's bits for the formats of a text. The editor only offers these three. */
export const BOLD = 1;
export const ITALIC = 2;
export const CODE = 16;

export const CALLOUT_MARKERS = {
  info: "NOTE",
  tip: "TIP",
  warning: "WARNING",
} as const satisfies Record<CalloutKind, string>;

export const VLAB_MARKER = "VLAB";

/** What may be written after `[!`, in capitals or not: GitHub's five words, and French ones. */
export const CALLOUT_ALIASES: ReadonlyMap<string, CalloutKind> = new Map([
  ["NOTE", "info"],
  ["INFO", "info"],
  ["TIP", "tip"],
  ["ASTUCE", "tip"],
  ["WARNING", "warning"],
  ["IMPORTANT", "warning"],
  ["CAUTION", "warning"],
  ["ATTENTION", "warning"],
]);

/** Titles of links: what a link of the editor has no words for in Markdown. */
export const VIDEO_TITLE = "Vidéo";
export const NEW_TAB_TITLE = "Nouvel onglet";

const LANGUAGES: ReadonlyMap<string, CodeLanguage> = new Map<string, CodeLanguage>([
  ...CODE_LANGUAGES.map(({ value }) => [value, value] as const),
  ["h", "c"],
  ["c++", "cpp"],
  ["hpp", "cpp"],
  ["py", "python"],
  ["sh", "bash"],
  ["shell", "bash"],
  ["console", "bash"],
  ["make", "makefile"],
  ["dts", "devicetree"],
  ["txt", "text"],
  ["plaintext", "text"],
]);

/** The language named after a fence; undefined when the lessons do not have it. */
export const codeLanguage = (name: string): CodeLanguage | undefined =>
  LANGUAGES.get(name.toLowerCase());

/** Where an export says the files of its course are. Only the name counts for the import. */
export const FILES_FOLDER = "fichiers";

/** Keys of the header written by the export, which the import leaves out without a word. */
export const HEADER_KEYS = ["cours", "module", "ordre"] as const;
