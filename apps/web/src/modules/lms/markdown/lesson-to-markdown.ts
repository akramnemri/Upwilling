import type { BlockContent, List, ListItem, PhrasingContent, RootContent } from "mdast";
import { toMarkdown } from "mdast-util-to-markdown";

import {
  BOLD,
  CALLOUT_MARKERS,
  type CalloutKind,
  CODE,
  FILES_FOLDER,
  HEADER_KEYS,
  ITALIC,
  type LessonContent,
  NEW_TAB_TITLE,
  VIDEO_TITLE,
  VLAB_MARKER,
} from "./format";

type Relation = number | { id: number } | null | undefined;

/** A node as stored: drafts are saved without validation, so nothing is certain but its type. */
type Stored = {
  type: string;
  children?: Stored[];
  text?: string;
  format?: number | string;
  tag?: string;
  listType?: string;
  start?: number;
  fields?: Record<string, unknown>;
};

export type LessonExport = {
  readonly title: string;
  readonly content: LessonContent | null | undefined;
  readonly header?: Partial<Record<(typeof HEADER_KEYS)[number], string | number>>;
  /** The name of a file of the course, or undefined when it no longer exists. */
  readonly fileName: (id: number) => string | undefined;
  /** From this lesson to the root of the course, for the addresses of its files. */
  readonly rootPath?: string;
};

export type ExportedLesson = {
  readonly markdown: string;
  /** What Markdown could not say, in French: never silent. */
  readonly problems: readonly string[];
};

/** A lesson as Markdown that the import reads back to the same content. */
export function lessonToMarkdown(lesson: LessonExport): ExportedLesson {
  const problems: string[] = [];
  const root = (lesson.content?.root.children ?? []) as Stored[];
  const converter = createConverter(lesson, problems);
  const body = toMarkdown(
    {
      type: "root",
      children: [
        { type: "heading", depth: 1, children: [{ type: "text", value: lesson.title }] },
        ...root.flatMap(converter),
      ],
    },
    { bullet: "-", fences: true, listItemIndent: "one", rule: "-" },
  );
  return { markdown: header(lesson.header) + body, problems };
}

/** YAML, for the tools that read it. A JSON text is also a YAML one. */
function header(values: LessonExport["header"] = {}): string {
  const lines = HEADER_KEYS.filter((key) => values[key] !== undefined).map(
    (key) => `${key}: ${JSON.stringify(values[key])}\n`,
  );
  return lines.length === 0 ? "" : `---\n${lines.join("")}---\n\n`;
}

function createConverter(
  { fileName, rootPath = "" }: LessonExport,
  problems: string[],
): (node: Stored) => RootContent[] {
  const inline = (nodes: Stored[] = []) => phrasing(nodes, problems);

  /** Relative to the lesson, so a reader finds the files put in the folder. */
  const fileUrl = (file: unknown): string => {
    const relation = file as Relation;
    const id = typeof relation === "object" ? relation?.id : relation;
    const name = id === undefined ? undefined : fileName(id);
    if (name === undefined) {
      problems.push("Un bloc montre un fichier qui n’existe plus.");
    }
    // Only what would change the meaning of an address is encoded: names stay readable.
    const safe = (name ?? "fichier-supprime").replace(/[%#?\\]/g, encodeURIComponent);
    return `${rootPath}${FILES_FOLDER}/${safe}`;
  };

  const block = (fields: Record<string, unknown>): RootContent[] => {
    const text = (name: string) => (typeof fields[name] === "string" ? fields[name] : "");
    switch (fields.blockType) {
      case "code":
        return [
          {
            type: "code",
            lang: text("language") || "text",
            meta: text("filename") === "" ? null : `title="${text("filename")}"`,
            value: text("code").replace(/\r\n?/g, "\n"),
          },
        ];
      case "callout":
        return [
          marked(
            CALLOUT_MARKERS[text("kind") as CalloutKind] ?? CALLOUT_MARKERS.info,
            text("text"),
          ),
        ];
      case "vlab":
        return [marked(VLAB_MARKER, text("title"))];
      case "figure":
        return paragraph([
          {
            type: "image",
            url: fileUrl(fields.file),
            alt: text("alt"),
            title: text("caption") || null,
          },
        ]);
      case "resource":
        return paragraph([
          {
            type: "link",
            url: fileUrl(fields.file),
            children: [{ type: "text", value: text("label") }],
          },
        ]);
      case "video":
        return paragraph([
          {
            type: "link",
            url: text("url").trim(),
            title: VIDEO_TITLE,
            children: [{ type: "text", value: text("title") }],
          },
        ]);
      default:
        problems.push(`Bloc « ${String(fields.blockType)} » inconnu de l’export.`);
        return [];
    }
  };

  return (node) => {
    switch (node.type) {
      case "paragraph":
        return paragraph(inline(node.children));
      case "heading": {
        const depth = node.tag === "h3" ? 3 : 2;
        const children = inline(node.children);
        if (depth === 3 && children.some(({ type }) => type === "break")) {
          problems.push("Un retour à la ligne dans un intertitre est devenu une espace.");
        }
        return children.length === 0 ? [] : [{ type: "heading", depth, children }];
      }
      case "quote": {
        const children = paragraph(inline(node.children));
        return children.length === 0 ? [] : [{ type: "blockquote", children }];
      }
      case "list":
        return [list(node, inline)];
      case "block":
        return block(node.fields ?? {});
      default:
        problems.push(`Élément « ${node.type} » inconnu de l’export : seul son texte est gardé.`);
        return paragraph(inline(node.children));
    }
  };
}

/** Empty paragraphs say nothing in Markdown: they are left out. */
const paragraph = (children: PhrasingContent[]): Extract<BlockContent, { type: "paragraph" }>[] =>
  children.length === 0 ? [] : [{ type: "paragraph", children }];

/** `> [!NOTE]`, then a plain text: a blank line starts a paragraph, any other line break is one. */
function marked(marker: string, text: string): RootContent {
  const [first = [], ...rest] = text
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/(?<!\n)\n\n/)
    .map((part) =>
      part
        .split("\n")
        .flatMap((line, index): PhrasingContent[] => [
          ...(index === 0 ? [] : [{ type: "break" } as const]),
          ...(line === "" ? [] : [{ type: "text", value: line } as const]),
        ]),
    );
  return {
    type: "blockquote",
    children: [
      // An `html` node is written as it is: any other would escape the bracket.
      ...paragraph([
        { type: "html", value: first.length === 0 ? `[!${marker}]` : `[!${marker}]\n` },
        ...first,
      ]),
      ...rest.flatMap(paragraph),
    ],
  };
}

/** The editor puts a nested list in an item of its own; Markdown puts it in the item above. */
function list(node: Stored, inline: (nodes?: Stored[]) => PhrasingContent[]): List {
  const items: ListItem[] = [];
  for (const { children = [] } of node.children ?? []) {
    const nested = children.filter(({ type }) => type === "list");
    const own = children.filter(({ type }) => type !== "list");
    let item = items.at(-1);
    if (item === undefined || nested.length === 0 || own.length > 0) {
      item = { type: "listItem", spread: false, children: paragraph(inline(own)) };
      items.push(item);
    }
    item.children.push(...nested.map((child) => list(child, inline)));
  }
  const ordered = node.listType === "number";
  return {
    type: "list",
    ordered,
    ...(ordered ? { start: node.start ?? 1 } : {}),
    spread: false,
    children: items,
  };
}

/** A piece of a line: what it is, and whether it is bold or italic around it. */
type Piece = { format: number; content: PhrasingContent };

function phrasing(nodes: Stored[], problems: string[]): PhrasingContent[] {
  const pieces: Piece[] = [];
  for (const node of nodes) {
    const last = pieces.at(-1);
    if (node.type === "linebreak") {
      pieces.push({ format: 0, content: { type: "break" } });
    } else if (node.type === "link" || node.type === "autolink") {
      const { url, newTab } = node.fields ?? {};
      pieces.push({
        format: 0,
        content: {
          type: "link",
          url: typeof url === "string" ? url : "",
          title: newTab === true ? NEW_TAB_TITLE : null,
          // A link holds no other link.
          children: phrasing(node.children ?? [], problems) as Extract<
            PhrasingContent,
            { type: "link" }
          >["children"],
        },
      });
    } else if (node.type === "text" || node.type === "tab") {
      const bits = typeof node.format === "number" ? node.format : 0;
      if ((bits & ~(BOLD | ITALIC | CODE)) !== 0) {
        problems.push(
          "Une mise en forme sans équivalent en Markdown (souligné, barré…) est perdue.",
        );
      }
      const value = node.text ?? "";
      const format = bits & (BOLD | ITALIC);
      const type = (bits & CODE) === 0 ? "text" : "inlineCode";
      if (value === "") {
        continue;
      }
      if (last?.format === format && last.content.type === type) {
        last.content.value += value;
      } else {
        pieces.push({ format, content: { type, value } });
      }
    } else {
      problems.push(`Élément « ${node.type} » inconnu de l’export : seul son texte est gardé.`);
      pieces.push(
        ...phrasing(node.children ?? [], problems).map((content) => ({ format: 0, content })),
      );
    }
  }
  // Invisible at the end, and a lone backslash in Markdown.
  while (pieces.at(-1)?.content.type === "break") {
    pieces.pop();
  }
  return nest(pieces);
}

/** Bold and italic pieces side by side become one `strong` or `emphasis`: Markdown cannot close and reopen in place. */
function nest(pieces: Piece[]): PhrasingContent[] {
  const result: PhrasingContent[] = [];
  let index = 0;
  while (index < pieces.length) {
    const first = pieces[index] as Piece;
    const [bold, italic] = [BOLD, ITALIC].map((bit) => runLength(pieces, index, bit)) as [
      number,
      number,
    ];
    const bit = bold >= italic ? BOLD : ITALIC;
    const length = Math.max(bold, italic);
    if (length === 0) {
      result.push(first.content);
      index += 1;
      continue;
    }
    const children = nest(
      pieces
        .slice(index, index + length)
        .map(({ format, content }) => ({ format: format & ~bit, content })),
    );
    result.push({ type: bit === BOLD ? "strong" : "emphasis", children });
    index += length;
  }
  return result;
}

/** How many pieces from `start` share this format. A line break in the middle of them does not stop it. */
function runLength(pieces: Piece[], start: number, bit: number): number {
  let end = start;
  for (let index = start; index < pieces.length; index += 1) {
    const { format, content } = pieces[index] as Piece;
    if ((format & bit) !== 0) {
      end = index + 1;
    } else if (content.type !== "break" || end === start) {
      break;
    }
  }
  return end - start;
}
