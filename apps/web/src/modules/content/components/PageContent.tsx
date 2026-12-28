import { Container, Heading, Section } from "@upwilling/design-system/react";

import type { Page } from "../../../payload-types";
import { OptionalRichText, PageBlocks } from "./PageBlocks";

/**
 * The body of a CMS page (Task 5.1): its opening, its introduction text, then its blocks. The page has exactly one
 * h1: the opening banner's when the first block is one, the page's own title otherwise (so a page written before
 * the page builder looks as it did).
 */
export function PageContent({ page }: Readonly<{ page: Page }>) {
  const blocks = page.layout ?? [];
  const opensWithHero = blocks[0]?.blockType === "hero";
  const hasText = page.content !== null && page.content !== undefined;

  return (
    <>
      {opensWithHero && <PageBlocks blocks={blocks.slice(0, 1)} />}
      {(!opensWithHero || hasText) && (
        <Section spacing="lg" {...(opensWithHero ? {} : { "aria-labelledby": "titre-page" })}>
          <Container width="prose" className="flex flex-col gap-6">
            {!opensWithHero && (
              <Heading level={1} id="titre-page" size="5xl">
                {page.title}
              </Heading>
            )}
            {hasText && (
              <div data-rich-text="">
                <OptionalRichText data={page.content} />
              </div>
            )}
          </Container>
        </Section>
      )}
      <PageBlocks blocks={opensWithHero ? blocks.slice(1) : blocks} />
    </>
  );
}
