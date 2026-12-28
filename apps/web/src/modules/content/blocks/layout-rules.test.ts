import { describe, expect, it } from "vitest";

import { layoutProblem } from "./layout-rules";

describe("the list of blocks of a page", () => {
  it("accepts no block, and a hero first", () => {
    expect(layoutProblem(null)).toBeNull();
    expect(layoutProblem([])).toBeNull();
    expect(layoutProblem([{ blockType: "hero" }, { blockType: "faq" }])).toBeNull();
  });

  it("refuses a hero anywhere else, so the page keeps one main title", () => {
    expect(layoutProblem([{ blockType: "faq" }, { blockType: "hero" }])).toContain("premier bloc");
    expect(layoutProblem([{ blockType: "hero" }, { blockType: "hero" }])).toContain("premier bloc");
  });

  it("refuses the same anchor twice, and the page frame's own", () => {
    const faq = (anchor: string | null) => ({ blockType: "faq", anchor });
    expect(layoutProblem([faq("a"), faq("b"), faq(null), faq("")])).toBeNull();
    expect(layoutProblem([faq("a"), faq("a")])).toContain("« a »");
    expect(layoutProblem([faq("contenu")])).toContain("« contenu »");
  });

  it("limits the number of blocks", () => {
    expect(layoutProblem(Array.from({ length: 31 }, () => ({ blockType: "faq" })))).toContain("30");
  });
});
