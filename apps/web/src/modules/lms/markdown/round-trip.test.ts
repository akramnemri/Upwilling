import { describe, expect, it } from "vitest";

import type { KnownFile } from "./file-names";
import type { LessonContent, LessonNode } from "./format";
import { lessonToMarkdown } from "./lesson-to-markdown";
import { markdownToLesson } from "./markdown-to-lesson";

// The promise of ADR-009: a lesson exported, then imported, is the same lesson.
const FILES: KnownFile[] = [
  { id: 7, filename: "schéma de la carte.png", mimeType: "image/png" },
  { id: 8, filename: "tp 100% (corrigé)#1.pdf", mimeType: "application/pdf" },
];
const fileName = (id: number) => FILES.find((file) => file.id === id)?.filename;

const text = (value: string, format = 0) => ({ type: "text", version: 1, text: value, format });
const br = { type: "linebreak", version: 1 };
const node = (type: string, children: unknown[], more = {}) =>
  ({ type, version: 1, children, ...more }) as unknown as LessonNode;
const p = (...children: unknown[]) => node("paragraph", children);
const link = (url: string, newTab: boolean, ...children: unknown[]) =>
  node("link", children, { fields: { linkType: "custom", newTab, url } });
const item = (value: number, ...children: unknown[]) => node("listitem", children, { value });
const list = (listType: "bullet" | "number", start: number, ...children: unknown[]) =>
  node("list", children, { listType, start, tag: listType === "bullet" ? "ul" : "ol" });
const block = (blockType: string, fields: Record<string, unknown>) =>
  ({ type: "block", version: 2, format: "", fields: { blockType, ...fields } }) as LessonNode;
const content = (...children: LessonNode[]): LessonContent => ({
  root: { type: "root", version: 1, direction: "ltr", format: "", indent: 0, children },
});

/** What the reader sees: no ids, no editor details, and neighbouring texts of the same format as one. */
function meaning(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.reduce<Record<string, unknown>[]>((result, child) => {
      const next = meaning(child) as Record<string, unknown>;
      const last = result.at(-1);
      if (next.type === "text" && last?.type === "text" && last.format === next.format) {
        last.text = `${String(last.text)}${String(next.text)}`;
      } else {
        result.push(next);
      }
      return result;
    }, []);
  }
  const {
    type,
    text: words,
    format,
    tag,
    listType,
    start,
    value: number,
    fields,
    children,
  } = value as Record<string, unknown>;
  const { id: _id, blockName: _name, ...kept } = (fields ?? {}) as Record<string, unknown>;
  return {
    type,
    ...(type === "text" ? { text: words, format } : {}),
    ...(type === "heading" || type === "list" ? { tag, listType, start } : {}),
    ...(type === "listitem" ? { value: number } : {}),
    ...(fields === undefined ? {} : { fields: kept }),
    ...(children === undefined ? {} : { children: meaning(children) }),
  };
}

function roundTrip(...children: LessonNode[]) {
  const { markdown, problems } = lessonToMarkdown({
    title: "Titre",
    content: content(...children),
    header: { cours: 'Le « C »: "bases"', module: "Un", ordre: 1.5 },
    fileName,
    rootPath: "../",
  });
  const result = markdownToLesson(markdown, FILES);
  if (!result.ok) {
    throw new Error(`${JSON.stringify(result.refusals)}\n${markdown}`);
  }
  return { markdown, problems, lesson: result.lesson };
}

function expectSame(...children: LessonNode[]) {
  const { markdown, problems, lesson } = roundTrip(...children);
  expect(meaning(lesson.content.root.children), markdown).toEqual(meaning(children));
  expect(lesson.title).toBe("Titre");
  expect([...problems, ...lesson.remarks], markdown).toEqual([]);
  return markdown;
}

describe("a lesson exported then imported", () => {
  it.each<[string, LessonNode[]]>([
    [
      "headings",
      [
        node("heading", [text("Un")], { tag: "h2" }),
        node("heading", [text("Deux")], { tag: "h3" }),
      ],
    ],
    [
      "bold, italic, code and line breaks",
      [
        p(text("Du "), text("gras", 1), text(", de l’"), text("italique", 2), text(" et ")),
        p(text("les deux", 3), text(" puis ", 1), text("int *p = `x`;", 16), br, text("fin")),
        p(text("gras", 1), text("italique", 2), text("x"), text("collé ", 1), text("code", 17)),
      ],
    ],
    [
      "links",
      [
        p(
          text("Voir "),
          link("https://example.test/a_b(c)?d=1&e=2", false, text("la "), text("page", 1)),
        ),
        p(link("https://example.test/", true, text("Nouvel onglet"))),
        p(
          link("mailto:contact@example.test", false, text("Écrire")),
          text(" "),
          link("/contact", false, text("ici")),
        ),
        p(link("https://www.youtube.com/watch?v=abcdefghijk", false, text("Un simple lien"))),
      ],
    ],
    [
      "lists inside lists",
      [
        list(
          "number",
          3,
          item(3, text("trois")),
          item(
            4,
            list(
              "bullet",
              1,
              item(1, text("a")),
              item(2, text("b"), br, text("suite")),
              item(3, list("number", 1, item(1, text("i")))),
            ),
          ),
          item(4, text("quatre", 1)),
        ),
        list("number", 1, item(1, text("une autre liste"))),
        list("bullet", 1, item(1, text("puce"))),
        list("bullet", 1, item(1, text("et encore une"))),
      ],
    ],
    [
      "quote",
      [
        node("quote", [text("Une"), br, br, text("citation", 2)]),
        node("quote", [text("[!NOTE] pas un encadré")]),
      ],
    ],
    [
      "code",
      [
        block("code", {
          language: "c",
          filename: 'un "nom".c',
          code: "int main(void) {\n\treturn 0; // ```\n}\n",
        }),
        block("code", { language: "devicetree", filename: "", code: "\n  &uart0 { };" }),
        block("code", { language: "text", filename: "", code: "" }),
      ],
    ],
    [
      "callouts",
      [
        block("callout", {
          kind: "info",
          text: "Une ligne.\nUne autre.\n\nUn paragraphe.\n\n\n  - pas une liste\n# ni un titre",
        }),
        block("callout", { kind: "tip", text: "*étoiles* et <b>balises</b>" }),
        block("callout", { kind: "warning", text: "[!NOTE]" }),
      ],
    ],
    [
      "figure",
      [
        block("figure", { file: 7, alt: "Une [carte]", caption: 'Dite « "A" »' }),
        block("figure", { file: 7, alt: "Sans légende", caption: "" }),
      ],
    ],
    [
      "video",
      [
        block("video", {
          title: "Présentation *complète*",
          url: "https://youtu.be/abcdefghijk?t=3",
        }),
      ],
    ],
    ["resource", [block("resource", { file: 8, label: "Sujet_1 du [TP]" })]],
    ["disabled lab", [block("vlab", { title: "Essayer à distance" })]],
    [
      "text that looks like Markdown",
      [
        p(text("# pas un titre")),
        p(text("- ni une liste"), br, text("1. ni celle-ci"), br, text("> ni une citation")),
        p(text("a | b"), br, text("--- | ---")),
        p(text("---")),
        p(text("*x* _y_ `z` [a](b) ![c](d) <br> &amp; \\ \\* <https://example.test>")),
        p(text("![a]: b"), br, text("[a]: https://example.test")),
        p(text("  des espaces  "), text(" gras ", 1), text(" ")),
        p(text("une"), text("\t"), text("tabulation")),
      ],
    ],
  ])("%s", (_name, children) => {
    expectSame(...children);
  });

  it("is readable without this application", () => {
    expect(
      expectSame(
        p(text("Un "), text("mot", 1), text(".")),
        block("callout", { kind: "warning", text: "Débranchez la carte." }),
        block("code", { language: "c", filename: "main.c", code: "int x;" }),
        block("figure", { file: 7, alt: "La carte", caption: "Vue de dessus" }),
        block("video", { title: "La carte", url: "https://vimeo.com/123456789" }),
        block("vlab", { title: "À distance" }),
      ),
    ).toMatchInlineSnapshot(`
      "---
      cours: "Le « C »: \\"bases\\""
      module: "Un"
      ordre: 1.5
      ---

      # Titre

      Un **mot**.

      > [!WARNING]
      > Débranchez la carte.

      \`\`\`c title="main.c"
      int x;
      \`\`\`

      ![La carte](<../fichiers/schéma de la carte.png> "Vue de dessus")

      [La carte](https://vimeo.com/123456789 "Vidéo")

      > [!VLAB]
      > À distance
      "
    `);
  });

  it("leaves out empty paragraphs and the line breaks nobody sees", () => {
    const { lesson } = roundTrip(p(), p(text("Texte"), br), p(text("")));
    expect(meaning(lesson.content.root.children)).toEqual(meaning([p(text("Texte"))]));
  });

  it("says what Markdown cannot express", () => {
    const { markdown, problems } = roundTrip(
      p(text("souligné", 8)),
      node("heading", [text("a"), br, text("b")], { tag: "h3" }),
      block("figure", { file: 99, alt: "Perdue", caption: "" }),
      block("inconnu", {}),
      node("horizontalrule", []),
    );
    expect(problems).toHaveLength(5);
    expect(markdown).toContain("fichiers/fichier-supprime");
  });

  // Characters and formats in any order: what a hand-written list of cases forgets. Always the same sequence.
  it("whatever the text", () => {
    let state = 20261229;
    const random = (max: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * max);
    };
    const pieces = [
      "a", "é", " ", "  ", "*", "**", "_", "`", "``", "[", "]", "(", ")", "!", "<", ">", "&", "&amp;", "#", "-", "+",
      "1.", "|", "\\", "~", ":", '"', "'", "=", "\t", "mot", "http://x.test", "a@b.test", "[!NOTE]", "- ", "# ", "> ", "https://", "www.",
    ]; // prettier-ignore
    const words = (count: number) =>
      Array.from({ length: 1 + random(count) }, () => pieces[random(pieces.length)]).join("");
    const inline = () =>
      Array.from({ length: 1 + random(5) }, (_, index): unknown => {
        const kind = random(9);
        if (kind === 0 && index > 0) {
          return br;
        }
        return kind === 1
          ? link("https://example.test/a", random(2) === 0, text(`x${words(3)}x`, random(4)))
          : text(words(4), [0, 0, 1, 2, 3, 16, 17][random(7)]);
      }).concat(text("."));
    const line = () => words(6).trim() || "a";
    for (let round = 0; round < 1500; round += 1) {
      const children = [
        p(...inline()),
        node(
          "heading",
          inline().filter((child) => child !== br),
          { tag: "h3" },
        ),
        node("quote", inline()),
        list(
          "bullet",
          1,
          item(1, ...inline()),
          item(2, list("number", 2, item(2, ...inline()))),
          item(2, ...inline()),
        ),
        block("callout", { kind: "tip", text: `${line()}\n${line()}\n\n${line()}` }),
        block("figure", { file: 7, alt: line(), caption: line() }),
        block("resource", { file: 8, label: line() }),
        block("video", { title: line(), url: "https://youtu.be/abcdefghijk" }),
        block("code", { language: "c", filename: line(), code: `${words(5)}\n${words(5)}` }),
        block("vlab", { title: line() }),
      ];
      const picked = children[round % children.length] as LessonNode;
      const { markdown, lesson } = roundTrip(picked);
      expect(meaning(lesson.content.root.children), markdown).toEqual(meaning([picked]));
    }
  }, 30_000); // hundreds of texts: more than the usual 5 s on a busy computer
});
