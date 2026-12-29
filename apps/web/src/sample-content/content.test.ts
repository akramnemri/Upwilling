import { describe, expect, it } from "vitest";

import { drawImage, SAMPLE_IMAGES } from "./images";
import { SAMPLE_ITEMS } from "./items";
import { p, typography } from "./text";

describe("the sample content", () => {
  it("gives each item a key of its own, after what it needs", () => {
    const seen = new Set<string>();
    for (const { key, needs = [] } of SAMPLE_ITEMS) {
      expect(seen.has(key), key).toBe(false);
      expect(needs.filter((need) => !seen.has(need))).toEqual([]);
      seen.add(key);
    }
  });

  it("draws light images", async () => {
    for (const name of SAMPLE_IMAGES) {
      const { size, mimetype } = await drawImage(name);
      expect(mimetype).toBe("image/webp");
      expect(size, name).toBeLessThan(60_000);
    }
  });
});

describe("typography", () => {
  it("keeps French punctuation with its word", () => {
    expect(typography("Prêt ? « Oui », en 3 jours : 1 200 €")).toBe(
      "Prêt\u00a0? «\u00a0Oui\u00a0», en 3\u00a0jours\u00a0: 1\u00a0200\u00a0€",
    );
  });

  it("leaves code and addresses alone", () => {
    const block = { blockType: "code", code: "a ? b : c", href: "/x ?" };
    expect(typography(block)).toEqual(block);
    expect(JSON.stringify(typography(p("Tapez `a ? b` ?")))).toContain('"a ? b"');
  });
});
