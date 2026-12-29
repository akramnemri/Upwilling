import { describe, expect, it } from "vitest";

import { baseName, findFile, type KnownFile } from "./file-names";
import { markdownToLesson } from "./markdown-to-lesson";
import { MAX_MARKDOWN_BYTES } from "./read-markdown";

const FILES: KnownFile[] = [
  { id: 1, filename: "schema.png", mimeType: "image/png" },
  { id: 2, filename: "sujet-1.pdf", mimeType: "application/pdf" },
];

function imported(markdown: string) {
  const result = markdownToLesson(markdown, FILES);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.refusals));
  }
  return result.lesson;
}
function refused(markdown: string) {
  const result = markdownToLesson(markdown, FILES);
  if (result.ok) {
    throw new Error("the file was accepted");
  }
  return result.refusals;
}

type Node = {
  type: string;
  tag?: string;
  text?: string;
  start?: number;
  fields?: { blockType?: string; [key: string]: unknown };
  children?: Node[];
};
const nodes = (markdown: string) => imported(markdown).content.root.children as unknown as Node[];
const words = (node: Node | undefined): string =>
  node === undefined
    ? ""
    : (node.text ?? (node.children ?? []).map(words).join(node.type === "list" ? "|" : ""));
/** Each node in short: its type or block, and its text. */
const outline = (markdown: string) =>
  nodes(markdown).map((node) =>
    `${node.fields?.blockType ?? node.tag ?? node.type} ${words(node)}`.trim(),
  );
const lines = (markdown: string) => imported(markdown).remarks.map(({ line }) => line);

describe("the title", () => {
  it("is the first « # », and only at the top", () => {
    expect(imported("# Le *titre*\n\nTexte").title).toBe("Le titre");
    expect(imported("Texte\n\n# Plus bas")).toMatchObject({ title: null, remarks: [{ line: 3 }] });
    expect(outline("Texte\n\n# Plus bas")).toEqual(["paragraph Texte", "h2 Plus bas"]);
    expect(refused(`# ${"a".repeat(151)}\n\nTexte`)).toMatchObject([{ line: 1 }]);
  });

  it("the header of our exports is left out silently, another one is reported, a text is never taken for one", () => {
    expect(imported('---\ncours: "C"\nordre: 1\n---\n\n# T\n\n#### Bas').remarks).toMatchObject([
      { line: 8 },
    ]);
    expect(imported("---\nauthor: x\ntags:\n  - y\n---\nTexte").remarks).toMatchObject([
      { line: 1, message: expect.stringContaining("author, tags") as string },
    ]);
    expect(outline("---\n\nUn texte\n\n---\n\nFin")).toEqual([
      "paragraph Un texte",
      "paragraph Fin",
    ]);
  });
});

describe("files of the course", () => {
  it("are found by name, whatever the folder", () => {
    for (const path of [
      "schema.png",
      "../fichiers/schema.png",
      "C:\\images\\schema.png",
      "/img/schema.png",
      "./SCHEMA.png",
    ]) {
      expect(nodes(`![La carte](${path} "Légende")`)[0]?.fields, path).toMatchObject({
        blockType: "figure", file: 1, alt: "La carte", caption: "Légende",
      }); // prettier-ignore
    }
    expect(imported("![La carte](schema.png)").remarks).toEqual([]);
  });

  it("a renamed file is used and reported; two candidates are not a match", () => {
    expect(nodes("[Le sujet](sujet.pdf)")[0]?.fields).toMatchObject({
      blockType: "resource",
      file: 2,
    });
    expect(imported("[Le sujet](sujet.pdf)").remarks[0]?.message).toContain("sujet-1.pdf");
    const two = [...FILES, { id: 3, filename: "sujet-2.pdf", mimeType: "application/pdf" }];
    expect(findFile(two, "sujet.pdf")).toBeUndefined();
    expect(findFile(two, "sujet-2.pdf")?.id).toBe(3);
  });

  it("a missing one leaves the block to complete, with its texts and its line", () => {
    const markdown =
      'Texte\n\n![Un montage](montage.png "Vue")\n\n[Notice](notice.pdf)\n\n![Site](https://example.test/schema.png)';
    const blocks = nodes(markdown)
      .slice(1)
      .map(({ fields }) => fields);
    expect(blocks).toMatchObject([
      { blockType: "figure", alt: "Un montage", caption: "Vue" },
      { blockType: "resource", label: "Notice" },
      { blockType: "figure", alt: "Site" },
    ]);
    expect(blocks.every((fields) => fields !== undefined && !("file" in fields))).toBe(true);
    expect(lines(markdown)).toEqual([3, 5, 7]);
    // A PDF is not an image, and an image needs a description.
    expect(imported("![](sujet-1.pdf)").remarks).toHaveLength(2);
  });

  it("reads names encoded or not", () => {
    expect(baseName("a/sch%C3%A9ma%20b.png")).toBe("schéma b.png");
    expect(baseName("100%.png")).toBe("100%.png");
  });
});

describe("what a lesson cannot hold is moved or kept in another form, and reported", () => {
  it.each<[string, string, string[], number[]]>([
    [
      "an image in a text",
      "Voir ![la carte](schema.png) ici",
      ["paragraph Voir  ici", "figure"],
      [1],
    ],
    [
      "a file in a text",
      "\nLire [le sujet](sujet-1.pdf) avant",
      ["paragraph Lire le sujet avant", "resource"],
      [2],
    ],
    ["a table", "| A | B |\n| - | - |\n| 1 | 2 |", ["code"], [1]],
    ["a separator", "Un\n\n---\n\nDeux", ["paragraph Un", "paragraph Deux"], [3]],
    ["small headings", "#### Quatre\n\n###### Six", ["h3 Quatre", "h3 Six"], [1, 3]],
    [
      "code in a list",
      "1. Un\n\n   ```c\n   int x;\n   ```\n\n2. Deux",
      ["ol Un", "code", "ol Deux"],
      [3],
    ],
    ["a list in a quote", "> Dit\n>\n> - a\n> - b", ["quote Dit", "ul a|b"], [3]],
    ["an unknown language", "```rust\nfn main() {}\n```", ["code"], [1]],
    ["options of a fence", "```c {1,3}\nint x;\n```", ["code"], [1]],
    ["an unknown callout", "> [!DANGER]\n> Haute tension", ["quote [!DANGER] Haute tension"], [1]],
    ["a checkbox", "- [ ] À faire", ["ul [ ] À faire"], [1]],
    [
      "other syntaxes",
      "Un\n~~barré~~ et[^1]\n$$x$$",
      ["paragraph Un ~~barré~~ et[^1] $$x$$"],
      [2, 2, 3],
    ],
    ["a title on a link", '[a](https://example.test "Info")', ["paragraph a"], [1]],
    [
      "a video in a text",
      'Voir [la vidéo](https://youtu.be/abcdefghijk "Vidéo") !',
      ["paragraph Voir la vidéo !"],
      [1],
    ],
  ])("%s", (_name, markdown, expected, at) => {
    expect(outline(markdown)).toEqual(expected);
    expect(lines(markdown)).toEqual(at);
  });

  it("a list goes on with its number after a block", () => {
    const [, , second] = nodes("1. Un\n\n   ![x](schema.png)\n\n2. Deux\n3. Trois");
    expect(second).toMatchObject({ start: 2, children: [{ value: 2 }, { value: 3 }] });
  });

  it("a table keeps its rows", () => {
    expect(nodes("> | A | B |\n> | - | - |\n> | 1 | 2 |").at(-1)?.fields?.code).toBe(
      "| A | B |\n| - | - |\n| 1 | 2 |",
    );
  });

  it("callouts: GitHub's words and French ones, plain text only", () => {
    expect(nodes("> [!astuce] Une **vraie** astuce\n>\n> - point")[0]?.fields).toMatchObject({
      blockType: "callout", kind: "tip", text: "Une vraie astuce\n\n- point",
    }); // prettier-ignore
    expect(lines("> [!astuce] Une **vraie** astuce\n>\n> - point")).toEqual([1, 3]);
  });

  it("a paragraph cut on several lines stays one, and Windows line ends change nothing", () => {
    expect(outline("Une phrase\r\ncoupée.\r\n\r\nFin\r\n")).toEqual([
      "paragraph Une phrase coupée.",
      "paragraph Fin",
    ]);
  });

  it("links by reference", () => {
    expect(nodes("[le site][s]\n\n[s]: https://example.test")[0]?.children?.[0]?.fields?.url).toBe(
      "https://example.test",
    );
  });

  it("a line taken for the address of a link is reported", () => {
    expect(lines("Texte\n\n[Important]: relire")).toEqual([3]);
  });
});

describe("refused files", () => {
  it.each([
    ["Texte\n\n<script>alert(1)</script>", 3],
    ["Un <b>mot</b>", 1],
    ["<!-- note -->", 1],
    ["std::vector<int> v", 1],
    ["# <img src=x onerror=alert(1)>\n\nTexte", 1],
    ["> [!NOTE]\n> <iframe src=x>", 2],
    ["[a](javascript:alert(1))", 1],
    ["[a](JaVaScRiPt&#58;alert(1))", 1],
    ["[a](data:text/html,x)", 1],
    ["[a](vbscript:x)", 1],
    ["[a](//example.test/x)", 1],
    ["[a](file:///etc/passwd)", 1],
    ["<javascript:alert(1)>", 1],
    ["\n[a][b]\n\n[b]: javascript:alert(1)", 2],
    ["[a]()", 1],
    ['[a](https://example.test/video "Vidéo")', 1],
    ["", 0],
    ["# Un titre seul", 0],
  ])("%j", (markdown, line) => {
    expect(refused(markdown)[0]?.line).toBe(line);
  });

  it("gives every reason at once", () => {
    expect(refused("<b>\n\n[a](data:x)\n\n<i>").map(({ line }) => line)).toEqual([1, 3, 5]);
  });

  it("an image's address never reaches the lesson", () => {
    expect(JSON.stringify(nodes("![x](javascript:alert(1))"))).not.toContain("javascript");
    expect(nodes("`<script>` et \\<b>").map(words)).toEqual(["<script> et <b>"]);
  });

  // Each of these keeps a naive converter busy for minutes, or ends it.
  const fill = (part: string) => part.repeat(Math.floor(MAX_MARKDOWN_BYTES / part.length));
  it.each([
    "[", "![", "[a](", "*a ", "*a_ ", "*a **a ", "<a ", "&", "\\", "`a``", "> a\n", "- a\n", "- a\n  - b\n    - c\n",
    ">", "> ", "- ", "1. ", "> - ", "a\n", "```\n", "|-|\n", "\t*", " ", "<b>\n\n", "[a]: /x\n", "**a** _b_\n\n", "---\n",
  ])("answers quickly to a file full of %j", (part) => {
    const result = markdownToLesson(fill(part), FILES);
    expect(typeof result.ok).toBe("boolean");
  }, 15_000); // prettier-ignore

  // A pattern that tries again at each space takes a minute on these.
  const spaces = " ".repeat(MAX_MARKDOWN_BYTES - 20);
  it.each([
    ["a line under a table's first row", `a|b\n${spaces}x|`],
    ["dashes, then spaces", `a|b\n-|-${spaces}x`],
    ["the middle of a text", `a${spaces}b`],
    ["the end of a line", `a${spaces}\nb`],
    ["the start of a line", `a\n${spaces}b`],
    ["encoded spaces", `a${"&#32;".repeat(20_000)}b`],
    ["a header", `---\n${spaces}\n--- x`],
    ["the end of a header", `---\na: b\n---${spaces}x`],
    ["a quote", `> a\n>${spaces}b`],
    ["a callout", `> [!NOTE]${spaces}b`],
    ["a list", `- a\n-${spaces}b`],
    ["a fence", `\`\`\`c${spaces}title="a"\nint x;\n\`\`\``],
    ["a title", `#${spaces}a\n\nb`],
    ["a link", `[a](${spaces}/b)`],
  ])(
    "answers quickly to a long run of spaces in %s",
    (_name, markdown) => {
      expect(typeof markdownToLesson(markdown, FILES).ok).toBe("boolean");
    },
    10_000,
  );
});
