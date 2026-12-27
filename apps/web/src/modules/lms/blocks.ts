import {
  BlocksFeature,
  BlockquoteFeature,
  BoldFeature,
  CodeBlock,
  FixedToolbarFeature,
  HeadingFeature,
  InlineCodeFeature,
  InlineToolbarFeature,
  ItalicFeature,
  lexicalEditor,
  LinkFeature,
  OrderedListFeature,
  ParagraphFeature,
  UnorderedListFeature,
} from "@payloadcms/richtext-lexical";
import type { Block, FilterOptions } from "payload";

/** Lesson content (ADR-009): an explicit whitelist of features and blocks, no raw HTML. */
export const CODE_LANGUAGES = {
  c: "C",
  cpp: "C++",
  python: "Python",
  bash: "Terminal",
  makefile: "Makefile",
  plaintext: "Texte",
};

const officialCodeBlock = CodeBlock({
  slug: "code",
  defaultLanguage: "c",
  languages: CODE_LANGUAGES,
});

/** Payload's official code block, plus a file name written ```c title="main.c" in Markdown. */
const codeBlock: Block = {
  ...officialCodeBlock,
  interfaceName: "LessonCodeBlock",
  labels: { singular: "Code", plural: "Codes" },
  fields: [
    ...officialCodeBlock.fields,
    { name: "filename", label: "Nom du fichier (facultatif)", type: "text" },
  ],
  jsx: {
    customStartRegex: /^[ \t]*```(\w+)?(?:[ \t]+title="([^"]*)")?/,
    customEndRegex: { optional: true, regExp: /[ \t]*```$/ },
    doNotTrimChildren: true,
    import: ({ children, openMatch }) => ({
      language: openMatch?.[1] ?? "plaintext",
      filename: openMatch?.[2] ?? "",
      code: children.replace(/^\n/, "").replace(/\n$/, ""),
    }),
    export: ({ fields }) => {
      const { language, filename, code } = fields as unknown as Record<string, string | undefined>;
      const title = filename ? ` title="${filename}"` : "";
      return `\`\`\`${language ?? "plaintext"}${title}\n${code ?? ""}\n\`\`\``;
    },
  },
};

export const CALLOUT_KINDS = { info: "Information", tip: "Astuce", warning: "Attention" } as const;

const calloutBlock: Block = {
  slug: "callout",
  interfaceName: "LessonCalloutBlock",
  labels: { singular: "Encadré", plural: "Encadrés" },
  fields: [
    {
      name: "kind",
      label: "Type",
      type: "select",
      required: true,
      defaultValue: "info",
      options: Object.entries(CALLOUT_KINDS).map(([value, label]) => ({ value, label })),
    },
    { name: "text", label: "Texte", type: "textarea", required: true },
  ],
  jsx: {
    import: ({ children, props }) => ({
      kind: String(props?.kind ?? "info"),
      text: children.trim(),
    }),
    export: ({ fields }) => ({
      props: { kind: (fields as unknown as { kind: string }).kind },
      children: (fields as unknown as { text: string }).text,
    }),
  },
};

const sameCourse: FilterOptions = ({ data }) => {
  const course: unknown = (data as { course?: unknown } | undefined)?.course;
  return typeof course === "number" ? { course: { equals: course } } : true;
};

const resourceBlock: Block = {
  slug: "resource",
  interfaceName: "LessonResourceBlock",
  labels: { singular: "Fichier à télécharger", plural: "Fichiers à télécharger" },
  fields: [
    {
      name: "file",
      label: "Fichier",
      type: "relationship",
      relationTo: "course-files",
      required: true,
      filterOptions: sameCourse,
    },
    { name: "label", label: "Texte du lien", type: "text", required: true },
  ],
  jsx: {
    import: ({ props }) => ({ file: Number(props?.file), label: String(props?.label ?? "") }),
    export: ({ fields }) => {
      const { file, label } = fields as unknown as { file: number | { id: number }; label: string };
      return { props: { file: typeof file === "object" ? file.id : file, label } };
    },
  },
};

/** Placeholder only (ADR-015): no link, no address, no integration. */
const vlabBlock: Block = {
  slug: "vlab",
  interfaceName: "LessonVlabBlock",
  labels: { singular: "Travaux pratiques VLAB (bientôt)", plural: "Travaux pratiques VLAB" },
  fields: [{ name: "title", label: "Titre", type: "text", required: true }],
  jsx: {
    import: ({ props }) => ({ title: String(props?.title ?? "") }),
    export: ({ fields }) => ({ props: { title: (fields as unknown as { title: string }).title } }),
  },
};

export const LESSON_BLOCKS = [codeBlock, calloutBlock, resourceBlock, vlabBlock];

export const lessonEditor = () =>
  lexicalEditor({
    features: [
      ParagraphFeature(),
      HeadingFeature({ enabledHeadingSizes: ["h2", "h3"] }),
      BoldFeature(),
      ItalicFeature(),
      InlineCodeFeature(),
      LinkFeature({ enabledCollections: [] }),
      UnorderedListFeature(),
      OrderedListFeature(),
      BlockquoteFeature(),
      BlocksFeature({ blocks: LESSON_BLOCKS }),
      FixedToolbarFeature(),
      InlineToolbarFeature(),
    ],
  });
