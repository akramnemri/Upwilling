import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { paragraphNode, richText, seedBlocks } from "../../../../scripts/seed-blocks-page";
import type { Media, Page } from "../../../payload-types";
import { PAGE_BLOCKS } from "../blocks/definitions";
import { PageContent } from "./PageContent";

const IMAGE: Media = {
  id: 7,
  alt: "Texte de l'image",
  url: "/api/media/file/photo.png",
  width: 2000,
  height: 1000,
  sizes: { large: { url: "/api/media/file/photo-1280.webp", width: 1280, height: 640 } },
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
};

const page = (data: Partial<Page>): Page => ({
  id: 1,
  title: "Titre de la page",
  slug: "page",
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
  ...data,
});

const render = (data: Partial<Page>) =>
  renderToStaticMarkup(createElement(PageContent, { page: page(data) }));

const count = (html: string, part: string) => html.split(part).length - 1;

/** The seed page's blocks, with its image populated as the site reads it. */
const allBlocks = (): NonNullable<Page["layout"]> =>
  seedBlocks("upwilling", IMAGE.id).map((block) =>
    block.blockType === "hero" ? { ...block, image: IMAGE } : block,
  );

describe("PageContent", () => {
  it("shows a page written before the page builder as before: its title, then its text", () => {
    const html = render({ content: richText([paragraphNode("Texte existant.")]) });
    expect(html).toMatch(/<h1[^>]*>Titre de la page<\/h1>/);
    expect(html).toContain("Texte existant.");
  });

  it("draws every block type of the page builder, with a single h1: the hero's", () => {
    const blocks = allBlocks();
    expect(new Set(blocks.map((block) => block.blockType))).toEqual(
      new Set(PAGE_BLOCKS.map((block) => block.slug)),
    );
    const html = render({ layout: blocks });
    expect(count(html, "<h1")).toBe(1);
    expect(html).not.toContain("Titre de la page");
    for (const block of blocks) {
      expect(html).toContain(block.title.replaceAll("'", "&#x27;"));
    }
    expect(html).toContain('id="etapes"');
    expect(html).toContain('src="/api/media/file/photo-1280.webp"');
    expect(html).toContain('alt="Texte de l&#x27;image"');
  });

  it("keeps the introduction text, between the hero and the other blocks", () => {
    const html = render({
      content: richText([paragraphNode("Texte existant.")]),
      layout: allBlocks(),
    });
    expect(html.indexOf("Une page composée")).toBeLessThan(html.indexOf("Texte existant."));
    expect(html.indexOf("Texte existant.")).toBeLessThan(html.indexOf("Un bloc de texte"));
  });

  it("survives unfinished blocks (a draft is previewed before it is complete)", () => {
    for (const { slug } of PAGE_BLOCKS) {
      const empty = { blockType: slug, title: null } as unknown as NonNullable<Page["layout"]>[0];
      expect(() => render({ layout: [empty] }), slug).not.toThrow();
    }
  });

  it("never draws an unsafe link, even stored in the database", () => {
    const html = render({
      layout: [
        {
          blockType: "hero",
          title: "Titre",
          lead: "Texte",
          actions: [{ label: "Piège", href: "javascript:alert(1)" }],
          announcement: { text: "Annonce", href: "//evil.example" },
        },
      ],
    });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("evil.example");
    expect(html).toContain("Annonce");
  });
});
