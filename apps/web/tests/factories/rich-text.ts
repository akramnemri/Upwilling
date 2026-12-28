const block = { format: "" as const, indent: 0, version: 1, direction: "ltr" as const };

/** Rich text as the editor stores it: one paragraph holding one link. */
export function richTextWithLink(url: string, type: "link" | "autolink" = "link") {
  const text = { type: "text", text: "Lien", format: 0, mode: "normal", style: "", detail: 0 };
  const link = {
    ...block,
    type,
    id: "lien",
    fields: { linkType: "custom", newTab: false, url },
    children: [{ ...text, version: 1 }],
  };
  return {
    root: { ...block, type: "root", children: [{ ...block, type: "paragraph", children: [link] }] },
  };
}

/** Addresses no editor may link to, and ordinary ones. */
export const UNSAFE_LINKS = [
  "javascript:alert(1)",
  "JavaScript:alert(1)",
  "data:text/html,x",
  "//example.test/page",
] as const;
export const SAFE_LINKS = [
  "https://example.test/page",
  "/actualites",
  "mailto:contact@example.test",
] as const;
