import { describe, expect, it } from "vitest";

import { pdfFile } from "../../../scripts/seed-documents";
import {
  documentFileProblem,
  documentStorageProblem,
  formatFileSize,
  MAX_DOCUMENT_BYTES,
  parseDocumentId,
} from "./definitions";

const text = (value: string) => Buffer.from(value, "latin1");
const problem = (name: string, data: Buffer) =>
  documentFileProblem({ name, data, size: data.length });

describe("documentFileProblem", () => {
  it.each(["statuts.pdf", "STATUTS.PDF"])("accepts a real PDF named %s", (name) => {
    expect(documentFileProblem(pdfFile(name))).toBeNull();
  });

  it.each([
    ["an image renamed .pdf", "photo.pdf", text("\x89PNG\r\n\x1a\n")],
    ["a web page renamed .pdf", "page.pdf", text("<html><script>alert(1)</script></html>")],
    ["a web page hiding a PDF further on", "page.pdf", text("<script></script>%PDF-1.4")],
    ["an empty file", "vide.pdf", text("")],
    ["a PDF with another extension", "statuts.html", pdfFile("x").data],
    ["a PDF without extension", "statuts", pdfFile("x").data],
  ])("refuses %s", (_label, name, data) => {
    expect(problem(name, data)).toContain("n’est pas un PDF");
  });

  it("refuses a file over the limit, not one at the limit", () => {
    const file = pdfFile("lourd.pdf");
    expect(documentFileProblem({ ...file, size: MAX_DOCUMENT_BYTES })).toBeNull();
    expect(documentFileProblem({ ...file, size: MAX_DOCUMENT_BYTES + 1 })).toContain("trop lourd");
  });
});

it("accepts no file in production until the private bucket exists", () => {
  expect(documentStorageProblem("production")).toContain("pas encore configuré");
  expect(documentStorageProblem("recette")).toBeNull();
  expect(documentStorageProblem("local")).toBeNull();
});

describe("parseDocumentId", () => {
  it("reads a database id", () => {
    expect(parseDocumentId("12")).toBe(12);
  });
  it.each(["", "0", "012", "-1", "1.5", "1e3", "12.pdf", "9999999999", "../1", " 1"])(
    "refuses %j",
    (value) => {
      expect(parseDocumentId(value)).toBeNull();
    },
  );
});

it.each([
  [0, "1 Ko"],
  [600, "1 Ko"],
  [245_760, "240 Ko"],
  [1_048_575, "1 Mo"],
  [1_258_291, "1,2 Mo"],
])("formatFileSize(%i) reads %s", (bytes, expected) => {
  expect(formatFileSize(bytes)).toBe(expected);
});
