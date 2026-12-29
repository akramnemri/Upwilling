import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";

import type { LessonContent } from "../markdown/format";
import {
  archive,
  courseFolder,
  fileSafe,
  fingerprint,
  type PublishedCourse,
} from "./course-folder";
import { folderStorage } from "./storage";

const content = {
  root: {
    type: "root",
    version: 1,
    direction: null,
    format: "",
    indent: 0,
    children: [
      { type: "block", version: 2, fields: { blockType: "resource", file: 4, label: "Sujet" } },
      { type: "block", version: 2, fields: { blockType: "figure", file: 9, alt: "Perdue" } },
    ],
  },
} satisfies LessonContent;

const COURSE: PublishedCourse = {
  id: 12,
  title: "Piloter une LED : l’essentiel",
  summary: "Un *cours* fictif.",
  modules: [
    { title: "Même titre", lessons: [{ title: "../../Évasion", content }] },
    { title: "Même titre", lessons: [{ title: "???", content }] },
  ],
  files: [
    { id: 4, name: "sujet.pdf", type: "application/pdf", bytes: 2048 },
    { id: 5, name: "inutile.pdf", type: "application/pdf", bytes: 1 },
  ],
};

describe("the folder of a course", () => {
  const files = new Map(courseFolder(COURSE));

  it("has a name per lesson that no title can break", () => {
    expect([...files.keys()]).toEqual([
      "piloter-une-led-l-essentiel-12/cours.md",
      "piloter-une-led-l-essentiel-12/fichiers.json",
      "piloter-une-led-l-essentiel-12/01-meme-titre/01-evasion.md",
      "piloter-une-led-l-essentiel-12/02-meme-titre/01-sans-titre.md",
    ]);
    expect(fileSafe("CON: a/b\\c")).toBe("con-a-b-c");
  });

  it("lists the files the lessons use, and what is missing", () => {
    const [overview = "", manifest = ""] = [...files.values()];
    expect(JSON.parse(manifest)).toEqual([
      {
        name: "sujet.pdf",
        type: "application/pdf",
        bytes: 2048,
        lessons: ["01-meme-titre/01-evasion.md", "02-meme-titre/01-sans-titre.md"],
      },
    ]);
    expect(overview).toContain("- sujet.pdf (2 Ko)");
    expect(overview).toContain("Un \\*cours\\* fictif.");
    expect(overview).toContain("## À vérifier");
    expect(overview).toContain("fichier qui n’existe plus");
  });

  it("gives a readable archive, the same for the same courses", () => {
    const list = courseFolder(COURSE);
    const zip = archive(list);
    expect(Buffer.from(zip).equals(Buffer.from(archive(courseFolder(COURSE))))).toBe(true);
    const back = Object.entries(unzipSync(zip)).map(([name, data]) => [name, strFromU8(data)]);
    expect(back).toEqual(list);
    expect(fingerprint(list)).toMatch(/^[\da-f]{12}$/);
    expect(fingerprint(courseFolder({ ...COURSE, summary: "Autre" }))).not.toBe(fingerprint(list));
  });
});

describe("the folder of the server", () => {
  let directory = "";
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it("creates itself, writes whole files, lists and removes them", async () => {
    directory = await mkdtemp(path.join(tmpdir(), "upwilling-exports-"));
    const folder = path.join(directory, "new");
    const storage = folderStorage(folder);
    expect(await storage.list()).toEqual([]);
    await storage.put("a.zip", new Uint8Array([1, 2]));
    expect(await readdir(folder)).toEqual(["a.zip"]);
    expect([...(await readFile(path.join(folder, "a.zip")))]).toEqual([1, 2]);
    await storage.remove("a.zip");
    await storage.remove("a.zip");
    expect(await storage.list()).toEqual([]);
  });
});
