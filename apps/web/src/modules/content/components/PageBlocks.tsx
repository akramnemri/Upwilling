import { RichText } from "@payloadcms/richtext-lexical/react";
import {
  AnnouncementPill,
  AudienceTracks,
  ButtonLink,
  FaqAccordion,
  FeatureBento,
  Hero,
  LogoStrip,
  PainPoints,
  PricingTiers,
  ProcessSteps,
  RichTextSection,
  StatsBand,
  Testimonials,
} from "@upwilling/design-system/react";
import type { LucideIcon } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";

import type { Media, Page } from "../../../payload-types";
import type { BlockIconName } from "../blocks/icons";
import { isSafeHref } from "../page-rules";
import { BLOCK_ICONS } from "./block-icons";

export type PageBlock = NonNullable<Page["layout"]>[number];

/**
 * The blocks of a page, drawn by the design system's section patterns (Task 5.1). A draft may be incomplete whatever
 * the generated types say (`required` is checked at publication), so nothing here assumes a field is filled: a
 * preview shows what exists.
 */
export function PageBlocks({ blocks }: Readonly<{ blocks: readonly PageBlock[] }>) {
  return blocks.map((block, index) => (
    <PageBlockSection key={block.id ?? `${block.blockType}-${index}`} block={block} />
  ));
}

type Optional<T> = T | null | undefined;

const text = (value: Optional<string>): string => value ?? "";

const rows = <T,>(value: Optional<T[]>): T[] => value ?? [];

const points = (value: Optional<{ text: string }[]>): string[] =>
  rows(value)
    .map((point) => text(point.text))
    .filter((point) => point !== "");

/** `{ [key]: value }` when there is something to show, `{}` otherwise: optional props are left out, never empty. */
function given<K extends string, V>(key: K, value: Optional<V>): Partial<Record<K, V>> {
  return value === null || value === undefined || value === ""
    ? {}
    : ({ [key]: value } as Record<K, V>);
}

const icon = (name: Optional<BlockIconName>): { icon?: LucideIcon } =>
  given("icon", name ? BLOCK_ICONS[name] : null);

type Display<B extends string> = { anchor?: Optional<string>; background?: Optional<B> };

/** The settings of the "Affichage" group, common to every block. */
const display = <B extends string>(block: Display<B>) => ({
  ...given("id", block.anchor),
  ...given("background", block.background),
});

type Intro = { eyebrow?: Optional<string>; title: string; lead?: Optional<string> };

const intro = (block: Intro) => ({
  title: text(block.title),
  ...given("eyebrow", block.eyebrow),
  ...given("lead", block.lead),
});

/** A button once both its text and a safe address are there; editors' addresses are checked again when drawn. */
function button(
  link: Optional<{ label?: Optional<string>; href?: Optional<string> }>,
  variant: "primary" | "secondary",
  key?: string,
): ReactNode {
  return link?.label && isSafeHref(link.href) ? (
    <ButtonLink key={key} href={link.href} variant={variant}>
      {link.label}
    </ButtonLink>
  ) : null;
}

function BlockImage({ media }: Readonly<{ media: Media }>) {
  const large = media.sizes?.large;
  // Images narrower than the "large" size keep only their original file.
  const file = large?.url ? large : media;
  if (!file.url || !file.width || !file.height) {
    return null;
  }
  return (
    <Image
      src={file.url}
      width={file.width}
      height={file.height}
      alt={media.alt}
      className="h-auto w-full rounded-xl"
      // The opening image is the largest thing on screen: load it first.
      priority
      // Resized once at upload (collections/media.ts): no image work in the web containers.
      unoptimized
    />
  );
}

function PageBlockSection({ block }: Readonly<{ block: PageBlock }>): ReactNode {
  switch (block.blockType) {
    case "hero": {
      const { announcement, image } = block;
      const actions = rows(block.actions)
        .map((action, index) =>
          button(action, index === 0 ? "primary" : "secondary", action.id ?? String(index)),
        )
        .filter((action) => action !== null);
      return (
        <Hero
          {...display(block)}
          title={text(block.title)}
          lead={text(block.lead)}
          highlights={points(block.highlights)}
          {...given("actions", actions.length > 0 ? actions : null)}
          {...given(
            "visual",
            typeof image === "object" && image !== null ? <BlockImage media={image} /> : null,
          )}
          {...given(
            "announcement",
            announcement?.text ? (
              <AnnouncementPill
                {...given("tag", announcement.tag)}
                {...given("href", isSafeHref(announcement.href) ? announcement.href : null)}
              >
                {announcement.text}
              </AnnouncementPill>
            ) : null,
          )}
        />
      );
    }
    case "richText":
      return (
        <RichTextSection
          {...display(block)}
          title={text(block.title)}
          {...given("eyebrow", block.eyebrow)}
        >
          <OptionalRichText data={block.text} />
        </RichTextSection>
      );
    case "stats":
      return (
        <StatsBand
          {...display(block)}
          title={text(block.title)}
          hideTitle={block.hideTitle === true}
          items={rows(block.items).map((item) => ({
            value: text(item.value),
            label: text(item.label),
          }))}
          {...given("note", block.note)}
        />
      );
    case "logoStrip":
      return (
        <LogoStrip
          {...display(block)}
          title={text(block.title)}
          hideTitle={block.hideTitle === true}
          pauseLabel="Mettre en pause le défilement"
          items={rows(block.items).map((item) => ({
            label: text(item.label),
            ...icon(item.icon),
          }))}
        />
      );
    case "painPoints":
      return (
        <PainPoints
          {...display(block)}
          {...intro(block)}
          items={rows(block.items).map((item) => ({
            title: text(item.title),
            text: text(item.text),
            ...icon(item.icon),
          }))}
        />
      );
    case "audienceTracks":
      return (
        <AudienceTracks
          {...display(block)}
          {...intro(block)}
          tracks={rows(block.tracks).map((track) => ({
            title: text(track.title),
            text: text(track.text),
            points: points(track.points),
            ...given("label", track.label),
            ...given("action", button(track.button, "secondary")),
          }))}
        />
      );
    case "features":
      return (
        <FeatureBento
          {...display(block)}
          {...intro(block)}
          items={rows(block.items).map((item) => ({
            title: text(item.title),
            text: text(item.text),
            size: item.wide === true ? "wide" : "regular",
            ...icon(item.icon),
          }))}
        />
      );
    case "steps":
      return (
        <ProcessSteps
          {...display(block)}
          {...intro(block)}
          deliverableLabel="Livrable :"
          steps={rows(block.steps).map((step) => ({
            title: text(step.title),
            text: text(step.text),
            ...given("deliverable", step.deliverable),
          }))}
        />
      );
    case "pricing":
      return (
        <PricingTiers
          {...display(block)}
          {...intro(block)}
          highlightLabel="Formule conseillée"
          tiers={rows(block.tiers).map((tier) => ({
            name: text(tier.name),
            price: text(tier.price),
            features: points(tier.points),
            highlighted: tier.highlighted === true,
            ...given("period", tier.period),
            ...given("description", tier.description),
            ...given(
              "action",
              button(tier.button, tier.highlighted === true ? "primary" : "secondary"),
            ),
          }))}
          {...given("note", block.note)}
        />
      );
    case "testimonials":
      return (
        <Testimonials
          {...display(block)}
          {...intro(block)}
          items={rows(block.items).map((item) => ({
            quote: text(item.quote),
            name: text(item.name),
            ...given("role", item.role),
          }))}
          {...given("note", block.note)}
        />
      );
    case "faq":
      return (
        <FaqAccordion
          {...display(block)}
          {...intro(block)}
          items={rows(block.items).map((item) => ({
            question: text(item.question),
            answer: text(item.answer),
          }))}
        />
      );
  }
}

export function OptionalRichText({ data }: Readonly<{ data: Page["content"] }>) {
  return data ? <RichText data={data} disableContainer /> : null;
}
