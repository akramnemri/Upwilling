import { randomBytes } from "node:crypto";

import type {
  Blockquote,
  Definition,
  Link,
  List,
  ListItem,
  Nodes,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
} from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";

// Imported directly: the module's entry points load Payload or React, for one rule on texts.
import { isSafeHref } from "../../content/page-rules";
import { parseVideoLink } from "../video-link";
import { baseName, findFile, isImage, type KnownFile } from "./file-names";
import {
  BOLD,
  CALLOUT_ALIASES,
  CODE,
  codeLanguage,
  HEADER_KEYS,
  ITALIC,
  type LessonContent,
  type LessonNode,
  NEW_TAB_TITLE,
  VIDEO_TITLE,
  VLAB_MARKER,
} from "./format";

export const MAX_TITLE_LENGTH = 150;
/** Quotes and lists inside each other. A lesson needs three or four; the converters call themselves at each level. */
const MAX_NESTING = 20;
const MAX_LIST_ITEMS = 2000;
/** About one second for the parser: 2000 signs in one paragraph, or 40 paragraphs of 300. */
const MAX_PARAGRAPH_WORK = 4_000_000;

/** Something to tell the author, with the line of their file. Line 0: the file as a whole. */
export type Remark = { readonly line: number; readonly message: string };

export type ImportedLesson = {
  /** From the `# title` at the top; null when there is none. */
  readonly title: string | null;
  readonly content: LessonContent;
  /** What was adapted, or must be completed by hand. */
  readonly remarks: readonly Remark[];
};

export type LessonImport =
  | { readonly ok: true; readonly lesson: ImportedLesson }
  /** Nothing is imported: every reason, so that the file is corrected once. */
  | { readonly ok: false; readonly refusals: readonly Remark[] };

/**
 * Markdown to the content of a lesson. Whatever the lessons cannot hold is kept in another form or refused, and always
 * reported with its line: nothing is dropped silently.
 */
export function markdownToLesson(markdown: string, files: readonly KnownFile[]): LessonImport {
  const text = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const complex = tooComplex(text);
  if (complex !== null) {
    return { ok: false, refusals: [complex] };
  }
  const { body, remarks } = withoutHeader(text);
  const tree = fromMarkdown(body);
  return isDeep(tree)
    ? {
        ok: false,
        refusals: [{ line: 0, message: "Trop de mises en forme les unes dans les autres." }],
      }
    : new LessonReader(body, tree, files, remarks).read();
}

/** Without recursion: this is what protects the functions below, which call themselves at each level. */
function isDeep(tree: Root): boolean {
  let level: Nodes[] = [tree];
  for (let depth = 0; level.length > 0; depth += 1) {
    // A list is two levels of the tree: the list, then its item.
    if (depth > MAX_NESTING * 3) {
      return true;
    }
    level = level.flatMap((node): Nodes[] => ("children" in node ? node.children : []));
  }
  return false;
}

/**
 * What would keep the server busy for a long time, found on the text before the parser meets it: its work grows with the
 * square of the signs in one paragraph, and of the items in the lists.
 */
function tooComplex(text: string): Remark | null {
  const lines = text.split("\n");
  let items = 0;
  for (const [index, line] of lines.entries()) {
    const markers = LIST_OR_QUOTE.exec(line)?.[0] ?? "";
    const levels = (markers.match(/>|[-+*]|\d{1,9}[.)]/g)?.length ?? 0) + indentOf(markers) / 4;
    if (levels > MAX_NESTING) {
      return {
        line: index + 1,
        message: "Trop de listes ou de citations les unes dans les autres.",
      };
    }
    items += /[-+*\d]/.test(markers) ? 1 : 0;
    if (items > MAX_LIST_ITEMS) {
      return { line: index + 1, message: "Trop d’éléments de liste : découpez la leçon." };
    }
  }
  const work = text
    .split(/\n[ \t]*\n/)
    .reduce((total, part) => total + (part.match(/[*_]+|[[\]]/g)?.length ?? 0) ** 2, 0);
  return work > MAX_PARAGRAPH_WORK
    ? {
        line: 0,
        message:
          "Un paragraphe contient trop de signes « * », « _ » ou « [ ] » : découpez-le avec des lignes vides.",
      }
    : null;
}

const LIST_OR_QUOTE = /^(?:[ \t]*(?:>|[-+*](?=[ \t]|$)|\d{1,9}[.)](?=[ \t]|$)))+/;
const indentOf = (markers: string) => markers.length - markers.trimStart().length;

/** The header some tools put between two `---` lines. Replaced by empty lines, so the other lines keep their number. */
function withoutHeader(text: string): { body: string; remarks: Remark[] } {
  const header = /^---[ \t]*\n((?:[^\n]*\n)*?)---[ \t]*(?:\n|$)/.exec(text);
  const lines = header?.[1]?.split("\n").slice(0, -1) ?? [];
  // A text between two separators is not a header.
  if (
    header === null ||
    !lines.every((line) => /^(?:[\w-]+:|[ \t]+\S|#|-[ \t]|[ \t]*$)/.test(line))
  ) {
    return { body: text, remarks: [] };
  }
  const unknown = lines
    .map((line) => /^([\w-]+):/.exec(line)?.[1])
    .filter((key) => key !== undefined && !(HEADER_KEYS as readonly string[]).includes(key));
  return {
    body: "\n".repeat(header[0].split("\n").length - 1) + text.slice(header[0].length),
    remarks:
      unknown.length === 0
        ? []
        : [{ line: 1, message: `En-tête du fichier non repris (${unknown.join(", ")}).` }],
  };
}

const newId = () => randomBytes(12).toString("hex");
const lexical = { format: "" as const, indent: 0, version: 1, direction: "ltr" as const };

const paragraphOf = (children: LessonNode[]): LessonNode => ({
  ...lexical,
  type: "paragraph",
  textFormat: 0,
  textStyle: "",
  children,
});

const blockOf = (blockType: string, fields: Record<string, unknown>): LessonNode => ({
  type: "block",
  version: 2,
  format: "",
  fields: { id: newId(), blockName: "", blockType, ...fields },
});

const linebreak: LessonNode = { type: "linebreak", version: 1 };

const textOf = (text: string, format: number): LessonNode => ({
  type: "text",
  version: 1,
  text,
  format,
  mode: "normal",
  style: "",
  detail: 0,
});

/** One item of a list, or a block that a list cannot hold: lists are rebuilt around the blocks. */
type Entry =
  { list: List; level: number; number: number; children: LessonNode[] } | { block: LessonNode };
type Item = Extract<Entry, { list: List }>;

const HTML_REFUSED =
  "Le code HTML n’est pas accepté. Écrivez-le en Markdown, ou entre accents graves (`…`) s’il s’agit de code.";
const TABLE_KEPT =
  "Les tableaux n’existent pas dans les leçons : celui-ci est gardé tel quel, dans un bloc de code.";
const OUT_OF_LIST =
  "Une liste ne contient que du texte : ce bloc est placé entre deux parties de la liste.";

/** Syntaxes of other tools that CommonMark reads as text. */
const KEPT_AS_TEXT = [
  { pattern: /~~[^~]+~~/, message: "Texte barré : non géré dans les leçons, gardé tel quel." },
  { pattern: /\[\^[^\]]+\]/, message: "Note de bas de page : non gérée, gardée telle quelle." },
  {
    pattern: /^:::/m,
    message: "Bloc « ::: » : non géré, gardé tel quel. Voyez le guide pour les encadrés.",
  },
  { pattern: /\$\$/, message: "Formule : non gérée dans les leçons, gardée telle quelle." },
] as const;

class LessonReader {
  private readonly refusals: Remark[] = [];
  private readonly definitions = new Map<string, Definition>();
  private readonly used = new Set<Definition>();

  constructor(
    private readonly source: string,
    private readonly tree: Root,
    private readonly files: readonly KnownFile[],
    private readonly remarks: Remark[],
  ) {}

  read(): LessonImport {
    this.collectDefinitions(this.tree);
    const [first, ...rest] = this.tree.children;
    const hasTitle = first?.type === "heading" && first.depth === 1;
    const title = hasTitle
      ? this.plain(first.children, "le titre").replace(/\n+/g, " ").trim()
      : "";
    if (title.length > MAX_TITLE_LENGTH) {
      this.refuse(first, `Titre trop long : ${MAX_TITLE_LENGTH} caractères au maximum.`);
    }
    const children = this.blocks(hasTitle ? rest : this.tree.children);
    for (const definition of this.definitions.values()) {
      if (!this.used.has(definition)) {
        // « [Important]: relire » is one too: its author meant a text.
        this.remark(
          definition,
          `Ligne retirée : « ${shorten(this.sourceOf(definition))} » définit un lien que rien n’utilise.`,
        );
      }
    }
    if (children.length === 0 && this.refusals.length === 0) {
      this.refusals.push({ line: 0, message: "Ce fichier ne contient aucun texte de leçon." });
    }
    return this.refusals.length > 0
      ? { ok: false, refusals: this.refusals }
      : {
          ok: true,
          lesson: {
            title: title === "" ? null : title,
            content: { root: { ...lexical, type: "root", children } },
            remarks: this.remarks,
          },
        };
  }

  private remark(node: Nodes | undefined, message: string) {
    this.remarks.push({ line: node?.position?.start.line ?? 0, message });
  }

  private refuse(node: Nodes | undefined, message: string) {
    this.refusals.push({ line: node?.position?.start.line ?? 0, message });
  }

  private sourceOf(node: Nodes): string {
    return this.source.slice(node.position?.start.offset, node.position?.end.offset);
  }

  /** `[text][name]` links find their address in `[name]: address` lines, wherever they are. The first one counts. */
  private collectDefinitions(node: Nodes) {
    if (node.type === "definition" && !this.definitions.has(node.identifier)) {
      this.definitions.set(node.identifier, node);
    }
    if ("children" in node) {
      node.children.forEach((child) => this.collectDefinitions(child));
    }
  }

  private blocks(nodes: readonly RootContent[]): LessonNode[] {
    return nodes.flatMap((node) => this.block(node));
  }

  private block(node: RootContent): LessonNode[] {
    switch (node.type) {
      case "paragraph":
        return this.paragraph(node);
      case "heading": {
        if (node.depth === 1 || node.depth > 3) {
          this.remark(
            node,
            node.depth === 1
              ? "Un seul titre « # », en haut du fichier : celui-ci devient un titre de niveau 2."
              : "Les leçons ont deux niveaux d’intertitres : celui-ci devient un titre de niveau 3.",
          );
        }
        const after: LessonNode[] = [];
        const children = this.inline(node.children, 0, after);
        const tag = node.depth <= 2 ? "h2" : "h3";
        return [
          ...(children.length === 0 ? [] : [{ ...lexical, type: "heading", tag, children }]),
          ...after,
        ];
      }
      case "blockquote":
        return this.quote(node);
      case "list":
        return this.list(node);
      case "code":
        return [this.code(node)];
      case "html":
        this.refuse(node, HTML_REFUSED);
        return [];
      case "thematicBreak":
        this.remark(
          node,
          "Les traits de séparation n’existent pas dans les leçons : celui-ci est retiré.",
        );
        return [];
      case "definition":
        return [];
      default:
        // Nothing else comes out of the parser without an extension.
        this.refuse(node, "Cet élément n’est pas compris.");
        return [];
    }
  }

  private code(node: Extract<RootContent, { type: "code" }>): LessonNode {
    const language = codeLanguage(node.lang ?? "text");
    if (language === undefined) {
      this.remark(node, `Langage « ${node.lang} » inconnu des leçons : le bloc est en « Texte ».`);
    }
    // To the last quote: a file name may hold one.
    const filename = /^title="(.*)"$/.exec(node.meta?.trim() ?? "")?.[1];
    if (node.meta && filename === undefined) {
      this.remark(
        node,
        `Après le langage, seul title="nom-du-fichier" est repris, pas « ${node.meta} ».`,
      );
    }
    return blockOf("code", {
      language: language ?? "text",
      filename: filename ?? "",
      code: node.value,
    });
  }

  private paragraph(node: Paragraph): LessonNode[] {
    if (isTable(this.sourceOf(node))) {
      this.remark(node, TABLE_KEPT);
      return [
        blockOf("code", {
          language: "text",
          filename: "",
          code: unquoted(this.sourceOf(node), node.position?.start.column ?? 1),
        }),
      ];
    }
    const alone = this.blockParagraph(node);
    if (alone !== null) {
      return alone;
    }
    const after: LessonNode[] = [];
    const children = this.inline(node.children, 0, after);
    return [...(children.length === 0 ? [] : [paragraphOf(children)]), ...after];
  }

  /** Images, a video or a file with nothing else in the paragraph; null for an ordinary paragraph. */
  private blockParagraph(node: Paragraph): LessonNode[] | null {
    const parts = node.children.filter(
      (child) => child.type !== "text" || child.value.trim() !== "",
    );
    if (parts.length === 0) {
      return null;
    }
    if (parts.every(({ type }) => type === "image" || type === "imageReference")) {
      return parts.flatMap((part) => this.image(part));
    }
    const [link, second] = parts;
    if (second !== undefined || (link?.type !== "link" && link?.type !== "linkReference")) {
      return null;
    }
    const target = this.target(link);
    if (target === null) {
      return null;
    }
    if (isTitle(target.title, VIDEO_TITLE)) {
      if (parseVideoLink(target.url) === null) {
        this.refuse(
          node,
          "Une vidéo doit avoir une adresse YouTube ou Vimeo complète (https://…).",
        );
        return [];
      }
      return [
        blockOf("video", {
          title: this.plain(link.children, "le titre d’une vidéo"),
          url: target.url,
        }),
      ];
    }
    return isFileAddress(target.url) ? [this.resource(link, target.url)] : null;
  }

  /** The address and title of a link or an image, reference or not. The parser only makes references that exist. */
  private target(node: PhrasingContent): { url: string; title: string | null } | null {
    if (node.type === "link" || node.type === "image") {
      return { url: node.url, title: node.title ?? null };
    }
    const definition =
      node.type === "linkReference" || node.type === "imageReference"
        ? this.definitions.get(node.identifier)
        : undefined;
    if (definition === undefined) {
      return null;
    }
    this.used.add(definition);
    return { url: definition.url, title: definition.title ?? null };
  }

  private image(node: PhrasingContent): LessonNode[] {
    const target = this.target(node);
    if (target === null || (node.type !== "image" && node.type !== "imageReference")) {
      return [];
    }
    const file = this.file(node, target.url, "L’image");
    if (file !== undefined && !isImage(file)) {
      this.remark(node, `« ${file.filename} » n’est pas une image : le bloc est à compléter.`);
    }
    if (!node.alt?.trim()) {
      this.remark(node, "Image sans texte alternatif : ajoutez-le dans le bloc avant de publier.");
    }
    return [
      blockOf("figure", {
        ...(file !== undefined && isImage(file) ? { file: file.id } : {}),
        alt: node.alt ?? "",
        caption: target.title ?? "",
      }),
    ];
  }

  private resource(node: Link | Extract<PhrasingContent, { type: "linkReference" }>, url: string) {
    const file = this.file(node, url, "Le fichier");
    return blockOf("resource", {
      ...(file === undefined ? {} : { file: file.id }),
      label: this.plain(node.children, "le texte d’un lien vers un fichier"),
    });
  }

  /** The course's file with this name. Nothing is ever fetched: an image on another site is one to add by hand. */
  private file(node: Nodes, url: string, kind: "L’image" | "Le fichier"): KnownFile | undefined {
    const name = baseName(url);
    const file = /^[a-z][a-z\d+.-]+:|^\/\//i.test(url) ? undefined : findFile(this.files, name);
    if (file === undefined) {
      const web = /^www\./i.test(url) ? " Pour une adresse web, commencez par https://." : "";
      this.remark(
        node,
        `${kind} « ${shorten(name || url)} » n’est pas dans les « Fichiers de cours » de ce cours. Ajoutez ce fichier, puis importez de nouveau ou choisissez-le dans le bloc.${web}`,
      );
    } else if (file.filename.normalize("NFC") !== name) {
      this.remark(
        node,
        `« ${shorten(name)} » : le fichier « ${file.filename} » du cours est utilisé.`,
      );
    }
    return file;
  }

  /** Text with its formats. Images and files, which need a paragraph of their own, go to `after`. */
  private inline(
    nodes: readonly PhrasingContent[],
    format: number,
    after: LessonNode[],
  ): LessonNode[] {
    return nodes.flatMap((node): LessonNode[] => {
      switch (node.type) {
        case "text":
          this.keptAsText(node, node.value);
          return [textOf(oneLine(node.value), format)];
        case "inlineCode":
          return [textOf(node.value, format | CODE)];
        case "strong":
          return this.inline(node.children, format | BOLD, after);
        case "emphasis":
          return this.inline(node.children, format | ITALIC, after);
        case "break":
          return [linebreak];
        case "link":
        case "linkReference":
          return this.link(node, format, after);
        case "image":
        case "imageReference":
          this.remark(node, "Image au milieu d’un texte : elle est placée après le paragraphe.");
          after.push(...this.image(node));
          return [];
        case "html":
          this.refuse(node, HTML_REFUSED);
          return [];
        default:
          this.refuse(node, "Cet élément n’est pas compris.");
          return [];
      }
    });
  }

  private link(
    node: Link | Extract<PhrasingContent, { type: "linkReference" }>,
    format: number,
    after: LessonNode[],
  ): LessonNode[] {
    const target = this.target(node);
    if (target === null) {
      return this.inline(node.children, format, after);
    }
    const { url, title } = target;
    if (isSafeHref(url)) {
      const newTab = isTitle(title, NEW_TAB_TITLE);
      if (title && !newTab) {
        this.remark(
          node,
          isTitle(title, VIDEO_TITLE)
            ? "Une vidéo doit être seule dans son paragraphe : celle-ci devient un lien ordinaire."
            : `Le titre « ${shorten(title)} » de ce lien n’est pas repris.`,
        );
      }
      return [
        {
          ...lexical,
          type: "link",
          version: 3,
          id: newId(),
          fields: { linkType: "custom", newTab, url },
          children: this.inline(node.children, format, after),
        },
      ];
    }
    if (isFileAddress(url)) {
      this.remark(
        node,
        "Fichier au milieu d’un texte : le téléchargement est placé après le paragraphe.",
      );
      after.push(this.resource(node, url));
      return this.inline(node.children, format, after);
    }
    this.refuse(
      node,
      `Adresse de lien refusée : « ${shorten(url)} ». Utilisez https://, mailto:, tel: ou une adresse du site qui commence par « / ».`,
    );
    return [];
  }

  private quote(node: Blockquote): LessonNode[] {
    const marker = this.marker(node);
    if (marker !== null) {
      return [marker];
    }
    const children: LessonNode[] = [];
    const after: LessonNode[] = [];
    for (const child of node.children) {
      if (child.type === "paragraph" && !isTable(this.sourceOf(child))) {
        const text = this.inline(child.children, 0, after);
        children.push(
          ...(children.length === 0 || text.length === 0 ? [] : [linebreak, linebreak]),
          ...text,
        );
      } else {
        this.remark(child, "Une citation ne contient que du texte : ce bloc est placé après elle.");
        after.push(...this.block(child));
      }
    }
    return [...(children.length === 0 ? [] : [{ ...lexical, type: "quote", children }]), ...after];
  }

  /** A quote that starts with `[!NOTE]` and the like: a callout, or the VLAB placeholder. */
  private marker(node: Blockquote): LessonNode | null {
    const [first, ...rest] = node.children;
    // Looked for in the source: the export writes a quote that really starts with « [!NOTE] » as `\[!NOTE]`.
    const word =
      first?.type === "paragraph" ? /^\[!(\p{L}+)\]/u.exec(this.sourceOf(first))?.[1] : undefined;
    if (first?.type !== "paragraph" || word === undefined) {
      return null;
    }
    const name = word.toUpperCase();
    const kind = CALLOUT_ALIASES.get(name);
    if (kind === undefined && name !== VLAB_MARKER) {
      this.remark(
        first,
        `Encadré « ${word} » inconnu : gardé comme citation. Utilisez NOTE, TIP ou WARNING.`,
      );
      return null;
    }
    const [lead, ...others] = first.children;
    if (lead?.type !== "text") {
      return null;
    }
    const opening: Paragraph = {
      ...first,
      children: [{ ...lead, value: lead.value.slice(`[!${word}]`.length).trimStart() }, ...others],
    };
    const what = kind === undefined ? "un bloc VLAB" : "un encadré";
    const text = [opening, ...rest]
      .map((child) => {
        if (child.type === "paragraph" && !isTable(this.sourceOf(child))) {
          return this.plain(child.children, what);
        }
        const html = firstHtml(child);
        if (html !== undefined) {
          this.refuse(html, HTML_REFUSED);
          return "";
        }
        this.remark(
          child,
          "Un encadré ne contient que du texte simple : cet élément y est gardé tel quel.",
        );
        return unquoted(this.sourceOf(child), child.position?.start.column ?? 1);
      })
      .join("\n\n")
      .trim();
    return kind === undefined
      ? blockOf("vlab", { title: text.replace(/\n+/g, " ") })
      : blockOf("callout", { kind, text });
  }

  /** Text without its formats, for the fields that hold plain text. */
  private plain(nodes: readonly PhrasingContent[], where: string): string {
    return nodes
      .map((node): string => {
        switch (node.type) {
          case "text":
            return oneLine(node.value);
          case "break":
            return "\n";
          case "html":
            this.refuse(node, HTML_REFUSED);
            return "";
          default:
            this.remark(
              node,
              `Pas de mise en forme, de lien ni d’image dans ${where} : seul le texte est gardé.`,
            );
            if ("children" in node) {
              const target = this.target(node);
              const inside = this.plain(node.children, where);
              return target === null || target.url === inside
                ? inside
                : `${inside} (${target.url})`;
            }
            return "value" in node ? node.value : ("alt" in node && node.alt) || "";
        }
      })
      .join("");
  }

  private keptAsText(node: Nodes, value: string) {
    for (const { pattern, message } of KEPT_AS_TEXT) {
      const found = value.search(pattern);
      if (found >= 0) {
        // One text may cover several lines of the file.
        const line =
          (node.position?.start.line ?? 0) + value.slice(0, found).split("\n").length - 1;
        this.remarks.push({ line, message });
      }
    }
  }

  private list(node: List): LessonNode[] {
    const entries: Entry[] = [];
    this.listEntries(node, 0, entries);
    const result: LessonNode[] = [];
    let run: Item[] = [];
    let split = false;
    const close = () => {
      // After a block, what remains of an inner list starts at the margin.
      const base = split ? (run[0]?.level ?? 0) : 0;
      result.push(
        ...nestedLists(
          run.map((item) => ({ ...item, level: Math.max(0, item.level - base) })),
          0,
        ),
      );
      run = [];
    };
    for (const entry of entries) {
      if ("block" in entry) {
        close();
        split = true;
        result.push(entry.block);
      } else {
        run.push(entry);
      }
    }
    close();
    return result;
  }

  private listEntries(node: List, level: number, entries: Entry[]) {
    node.children.forEach((item, index) => {
      if (/^\[[ xX]\][ \t]/.test(this.sourceOf(item).replace(/^\S+[ \t]+/, ""))) {
        this.remark(item, "Case à cocher : non gérée dans les leçons, gardée comme du texte.");
      }
      this.listItem(item, { list: node, level, number: (node.start ?? 1) + index }, entries);
    });
  }

  private listItem(item: ListItem, place: Omit<Item, "children">, entries: Entry[]) {
    // A list directly in an item: the editor nests the same way, without an empty item above.
    let current: Item | null = null;
    if (item.children[0]?.type !== "list") {
      current = { ...place, children: [] };
      entries.push(current);
    }
    for (const child of item.children) {
      if (child.type === "list") {
        this.listEntries(child, place.level + 1, entries);
        current = null;
        continue;
      }
      const special =
        child.type !== "paragraph" || isTable(this.sourceOf(child)) || this.isBlockParagraph(child);
      if (child.type === "paragraph" && !special && current !== null) {
        const after: LessonNode[] = [];
        const text = this.inline(child.children, 0, after);
        current.children.push(
          ...(current.children.length === 0 ? [] : [linebreak, linebreak]),
          ...text,
        );
        if (after.length > 0) {
          entries.push(...after.map((block) => ({ block })));
          current = null;
        }
        continue;
      }
      this.remark(child, OUT_OF_LIST);
      entries.push(...this.block(child).map((block) => ({ block })));
      current = null;
    }
  }

  /** Asked before converting, so that nothing is reported twice. */
  private isBlockParagraph(node: Paragraph): boolean {
    const before = [this.remarks.length, this.refusals.length] as const;
    const result = this.blockParagraph(node) !== null;
    this.remarks.length = before[0];
    this.refusals.length = before[1];
    return result;
  }
}

/** Lexical's lists: an inner list sits in an item of its own, which does not count in the numbers. */
function nestedLists(items: readonly Item[], level: number): LessonNode[] {
  const lists: LessonNode[] = [];
  let index = 0;
  while (index < items.length) {
    // The items of one Markdown list at this level, and everything deeper between them.
    const source = items.slice(index).find((item) => item.level === level)?.list;
    let end = index;
    while (
      end < items.length &&
      ((items[end] as Item).level > level || (items[end] as Item).list === source)
    ) {
      end += 1;
    }
    lists.push(oneList(items.slice(index, end), level, source));
    index = end;
  }
  return lists;
}

function oneList(items: readonly Item[], level: number, source: List | undefined): LessonNode {
  const ordered = source?.ordered === true;
  const start = ordered ? (items.find((item) => item.level === level)?.number ?? 1) : 1;
  const children: LessonNode[] = [];
  let value = start;
  let index = 0;
  while (index < items.length) {
    const item = items[index] as Item;
    let end = index + 1;
    let content = item.children;
    if (item.level > level) {
      while (end < items.length && (items[end] as Item).level > level) {
        end += 1;
      }
      content = nestedLists(items.slice(index, end), level + 1);
    }
    children.push({ ...lexical, type: "listitem", indent: level, value, children: content });
    if (item.level === level) {
      value += 1;
    }
    index = end;
  }
  return {
    ...lexical,
    type: "list",
    listType: ordered ? "number" : "bullet",
    tag: ordered ? "ol" : "ul",
    start,
    children,
  };
}

function firstHtml(node: Nodes): Nodes | undefined {
  if (node.type === "html") {
    return node;
  }
  return "children" in node ? node.children.map(firstHtml).find(Boolean) : undefined;
}

/** A single line break in a Markdown file is a space: files are often cut at 80 characters. The parser trims the lines. */
const oneLine = (text: string) => text.replaceAll("\n", " ");

/** Whatever its capitals and accents. */
function isTitle(title: string | null, expected: string): boolean {
  const simple = (text: string) =>
    text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return title !== null && simple(title) === simple(expected);
}

const shorten = (text: string) => (text.length > 80 ? `${text.slice(0, 80)}…` : text);

/** An address without a scheme and not from the site's root: a file next to the lesson. */
const isFileAddress = (url: string) => !/^(?:[a-z][a-z\d+.-]+:|[/\\#?]|$)/i.test(url);

/** Rows, with a line of dashes under the first one. */
function isTable(source: string): boolean {
  const lines = source.split("\n");
  return lines.some((line, index) => {
    const above = lines[index - 1];
    return (
      above?.includes("|") === true &&
      // Written by the export: a paragraph with a line break, not a table.
      !above.endsWith("\\") &&
      line.includes("|") &&
      isDashes(line)
    );
  });
}

/** `| --- | :-: |`. Cell by cell: one pattern for the whole line takes seconds on a line full of spaces. */
function isDashes(line: string): boolean {
  const cells = line
    .replace(/^[\s>]+/, "")
    .split("|")
    .map((cell) => cell.trim());
  const inside = cells.slice(cells[0] === "" ? 1 : 0, cells.at(-1) === "" ? -1 : undefined);
  return inside.length > 0 && inside.every((cell) => /^:?-+:?$/.test(cell));
}

/** The lines of an element inside a quote or a list, without the marks and spaces of what contains it. */
function unquoted(source: string, column: number): string {
  const margin = new RegExp(`^[ \\t>]{0,${column - 1}}`);
  return source
    .split("\n")
    .map((line, index) => (index === 0 ? line : line.replace(margin, "")))
    .join("\n");
}
