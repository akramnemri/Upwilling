import type { Media, MembershipPlan, News, Page, PublicSession, Training } from "../payload-types";
import type { TenantSlug } from "../modules/core";
import { daysAgo, sessionDates } from "./dates";
import { drawImage, type SampleImage } from "./images";
import type { SampleContext, SampleItem } from "./loader";
import { p, richText, typography } from "./text";

/** Turns the texts of academy.ts and career-boost.ts into documents. Everything is published, in French. */
export const EXAMPLE_NOTE = "Texte d’exemple, à relire ou à remplacer.";

type Node = News["content"]["root"]["children"][number];
type Blocks = NonNullable<Page["layout"]>;

const options = ({ req }: SampleContext) => ({ req, overrideAccess: true, depth: 0 }) as const;

const imageKey = (name: SampleImage): string => `image:${name}`;
/** `{ image }` once drawn and stored, nothing otherwise: images are always optional. */
const image = (context: SampleContext, name: SampleImage): { image?: number } => {
  const id = context.ref(imageKey(name));
  return id === null ? {} : { image: id };
};

export const sampleImage = (
  site: TenantSlug,
  name: SampleImage,
  alt: Media["alt"],
): SampleItem => ({
  key: imageKey(name),
  label: `Image « ${name} »`,
  site,
  create: async (context) => {
    const { id } = await context.payload.create({
      collection: "media",
      data: typography({ alt, tenant: context.tenant }),
      file: await drawImage(name),
      ...options(context),
    });
    return [{ collection: "media", id }];
  },
});

type PageText = {
  slug: string;
  title: string;
  seo: { title: string; description: string };
  hero: { title: string; lead: string; highlights?: string[]; actions?: [string, string][] };
  image?: SampleImage;
  blocks: Blocks;
};

/** Every page opens with a banner that says it is an example. */
export const samplePage = (site: TenantSlug, page: PageText): SampleItem => ({
  key: `page:${site}:${page.slug}`,
  label: `Page « ${page.title} » (${site})`,
  site,
  taken: { collection: "pages", where: { slug: { equals: page.slug } } },
  create: async (context) => {
    const picture = page.image === undefined ? {} : image(context, page.image);
    const { id } = await context.payload.create({
      collection: "pages",
      data: typography({
        title: page.title,
        slug: page.slug,
        seo: { ...page.seo, ...picture },
        layout: [
          {
            blockType: "hero" as const,
            title: page.hero.title,
            lead: page.hero.lead,
            highlights: (page.hero.highlights ?? []).map((text) => ({ text })),
            actions: (page.hero.actions ?? []).map(([label, href]) => ({ label, href })),
            announcement: { tag: "Exemple", text: "Page de démonstration, à valider" },
            ...picture,
          },
          ...page.blocks,
        ],
        tenant: context.tenant,
        _status: "published" as const,
      }),
      ...options(context),
    });
    return [{ collection: "pages", id }];
  },
});

type Article = {
  slug: string;
  title: string;
  summary: string;
  image: SampleImage;
  /** How many days before the command runs. */
  age: number;
  featured?: boolean;
  highlightOnOtherSite?: boolean;
  text: Node[];
};

export const sampleArticle = (site: TenantSlug, article: Article): SampleItem => ({
  key: `news:${site}:${article.slug}`,
  label: `Actualité « ${article.title} » (${site})`,
  site,
  taken: { collection: "news", where: { slug: { equals: article.slug } } },
  create: async (context) => {
    const { slug, title, summary, featured = false, highlightOnOtherSite = false } = article;
    const { id } = await context.payload.create({
      collection: "news",
      data: typography({
        slug,
        title,
        summary,
        featured,
        highlightOnOtherSite,
        ...image(context, article.image),
        content: richText(...article.text, p(`*${EXAMPLE_NOTE}*`)),
        publishedOn: daysAgo(context.today, article.age),
        tenant: context.tenant,
        _status: "published" as const,
      }),
      ...options(context),
    });
    return [{ collection: "news", id }];
  },
});

type TrainingText = Pick<
  Training,
  "slug" | "title" | "summary" | "theme" | "level" | "format" | "durationHours"
> & {
  /** Null: « Sur devis ». A price is an example, and the summary says so. */
  priceExclTaxCents: number | null;
  objectives: Node[];
  programme: Node[];
  prerequisites: Node[];
};

const trainingKey = (slug: string): string => `training:${slug}`;

export const sampleTraining = (training: TrainingText): SampleItem => ({
  key: trainingKey(training.slug),
  label: `Formation « ${training.title} »`,
  site: "upwilling",
  taken: { collection: "trainings", where: { slug: { equals: training.slug } } },
  create: async (context) => {
    const { objectives, programme, prerequisites, priceExclTaxCents, summary, ...fields } =
      training;
    const { id } = await context.payload.create({
      collection: "trainings",
      data: typography({
        ...fields,
        summary: priceExclTaxCents === null ? summary : `${summary} Tarif d’exemple.`,
        priceExclTaxCents,
        onQuote: priceExclTaxCents === null,
        objectives: richText(...objectives),
        programme: richText(
          ...programme,
          p("*Programme d’exemple, à valider par l’équipe pédagogique.*"),
        ),
        prerequisites: richText(...prerequisites),
        tenant: context.tenant,
        _status: "published" as const,
      }),
      ...options(context),
    });
    return [{ collection: "trainings", id }];
  },
});

/** The item's document, which `needs` promises. */
export function required(context: SampleContext, key: string): number {
  const id = context.ref(key);
  if (id === null) {
    throw new Error(`${key} is needed and missing.`);
  }
  return id;
}

export const sampleSession = (
  training: string,
  weeks: number,
  days: number,
  place: Pick<PublicSession, "location" | "capacity">,
): SampleItem => ({
  key: `session:${training}:${weeks}`,
  label: `Session de « ${training} » (dans ${weeks} semaines environ)`,
  site: "upwilling",
  needs: [trainingKey(training)],
  create: async (context) => {
    const { id } = await context.payload.create({
      collection: "public-sessions",
      data: typography({
        status: "open" as const,
        training: required(context, trainingKey(training)),
        ...sessionDates(context.today, weeks, days),
        startsAt_tz: "Europe/Paris" as const,
        endsAt_tz: "Europe/Paris" as const,
        ...place,
        tenant: context.tenant,
      }),
      ...options(context),
    });
    return [{ collection: "public-sessions", id }];
  },
});

export const samplePlan = (
  plan: Pick<MembershipPlan, "name" | "amountCents" | "position"> & { description: string },
): SampleItem => ({
  key: `plan:${plan.position}`,
  label: `Formule d’adhésion « ${plan.name} »`,
  site: "careerboost",
  taken: { collection: "membership-plans", where: { name: { equals: plan.name } } },
  create: async (context) => {
    const { id } = await context.payload.create({
      collection: "membership-plans",
      data: typography({ ...plan, durationMonths: 12, active: true, tenant: context.tenant }),
      ...options(context),
    });
    return [{ collection: "membership-plans", id }];
  },
});

type Links = [label: string, href: string][];
const toRows = (links: Links) => links.map(([label, href]) => ({ label, href }));

export const sampleNavigation = (
  site: TenantSlug,
  menu: { items: Links; button: Links[number]; footer: [title: string, links: Links][] },
): SampleItem => ({
  key: `navigation:${site}`,
  label: `Menu et pied de page (${site})`,
  site,
  // One per site: whoever filled it in keeps it.
  taken: { collection: "navigation", where: { id: { exists: true } } },
  create: async (context) => {
    const [label, href] = menu.button;
    const { id } = await context.payload.create({
      collection: "navigation",
      data: typography({
        items: toRows(menu.items),
        button: { label, href },
        footerColumns: menu.footer.map(([title, links]) => ({ title, links: toRows(links) })),
        tenant: context.tenant,
      }),
      ...options(context),
    });
    return [{ collection: "navigation", id }];
  },
});
