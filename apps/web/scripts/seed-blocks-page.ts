/**
 * The demonstration page built from blocks (Task 5.1), one per site: every block of the page builder once, so the
 * e2e tests and a person at `/exemple-blocs` see them all. Synthetic content only: the figures, prices and quotes
 * are examples and say so.
 */
import type { Page } from "../src/payload-types";

export const SEED_BLOCKS_PAGE_SLUG = "exemple-blocs";

type SeedSite = "upwilling" | "careerboost";

export const SEED_BLOCKS_PAGES = {
  upwilling: {
    title: "Exemple de page (académie)",
    heroTitle: "Une page composée de blocs, côté académie",
    seoTitle: "Exemple de page | Académie",
    seoDescription: "Page de démonstration du site de l'académie, composée de blocs.",
  },
  careerboost: {
    title: "Exemple de page (association)",
    heroTitle: "Une page composée de blocs, côté association",
    seoTitle: "Exemple de page | Association",
    seoDescription: "Page de démonstration du site de l'association, composée de blocs.",
  },
} as const satisfies Record<SeedSite, unknown>;

type RichText = NonNullable<Page["content"]>;

const textNode = (text: string, format = 0) => ({
  type: "text",
  text,
  format,
  style: "",
  mode: "normal",
  detail: 0,
  version: 1,
});

const block = { format: "" as const, indent: 0, version: 1, direction: "ltr" as const };

export const paragraphNode = (text: string) => ({
  ...block,
  type: "paragraph",
  textFormat: 0,
  textStyle: "",
  children: [textNode(text)],
});

/** Lexical rich text, the shape Payload's editor stores. */
export const richText = (children: RichText["root"]["children"]): RichText => ({
  root: { ...block, type: "root", children },
});

export function seedBlocks(site: SeedSite, imageId: number): NonNullable<Page["layout"]> {
  return [
    {
      blockType: "hero",
      title: SEED_BLOCKS_PAGES[site].heroTitle,
      lead: "Chaque section de cette page est un bloc que l'équipe modifie elle-même.",
      actions: [
        { label: "Voir les étapes", href: "#etapes" },
        { label: "À propos", href: "/a-propos" },
      ],
      highlights: [{ text: "Contenu fictif" }, { text: "Onze blocs" }],
      image: imageId,
      announcement: { tag: "Exemple", text: "Page de démonstration", href: "#questions" },
    },
    {
      blockType: "logoStrip",
      title: "Technologies citées en exemple",
      hideTitle: true,
      items: [
        { label: "Linux", icon: "terminal" },
        { label: "Git", icon: "git" },
        { label: "Python", icon: "cpu" },
      ],
    },
    {
      blockType: "richText",
      eyebrow: "Texte",
      title: "Un bloc de texte",
      text: richText([
        paragraphNode("Un paragraphe de démonstration."),
        { ...block, type: "heading", tag: "h3", children: [textNode("Un sous-titre")] },
        {
          ...block,
          type: "list",
          listType: "bullet",
          tag: "ul",
          start: 1,
          children: [
            { ...block, type: "listitem", value: 1, children: [textNode("Un premier point")] },
            { ...block, type: "listitem", value: 2, children: [textNode("Un second point")] },
          ],
        },
      ]),
    },
    {
      blockType: "stats",
      title: "Chiffres d'exemple",
      background: "primary",
      items: [
        { value: "12", label: "Chiffre d'exemple" },
        { value: "34 %", label: "Autre chiffre d'exemple" },
      ],
      note: "Chiffres fictifs, pour la démonstration.",
    },
    {
      blockType: "painPoints",
      eyebrow: "Situations",
      title: "Des situations vécues",
      items: [
        { icon: "clock", title: "Le temps manque", text: "Exemple de situation." },
        { icon: "compass", title: "Par où commencer ?", text: "Autre exemple de situation." },
      ],
    },
    {
      blockType: "audienceTracks",
      title: "Deux parcours au choix",
      lead: "Une introduction facultative.",
      tracks: [
        {
          label: "En ligne",
          title: "Parcours d'exemple A",
          text: "Description du parcours A.",
          points: [{ text: "À votre rythme" }],
          button: { label: "Découvrir le parcours A", href: "/a-propos" },
        },
        {
          label: "Sur place",
          title: "Parcours d'exemple B",
          text: "Description du parcours B.",
          points: [{ text: "En petit groupe" }],
        },
      ],
    },
    {
      blockType: "features",
      title: "Une grille d'atouts",
      items: [
        { icon: "target", title: "Atout large", text: "Exemple sur deux colonnes.", wide: true },
        { icon: "users", title: "Atout simple", text: "Exemple sur une colonne." },
      ],
    },
    {
      blockType: "steps",
      anchor: "etapes",
      title: "Trois étapes",
      steps: [
        { title: "Échanger", text: "Première étape.", deliverable: "un compte rendu" },
        { title: "Préparer", text: "Deuxième étape." },
        { title: "Démarrer", text: "Troisième étape." },
      ],
    },
    {
      blockType: "pricing",
      title: "Des formules d'exemple",
      tiers: [
        { name: "Exemple A", price: "10 €", period: "par mois", points: [{ text: "Un accès" }] },
        {
          name: "Exemple B",
          price: "20 €",
          period: "par mois",
          points: [{ text: "Deux accès" }],
          highlighted: true,
          button: { label: "En savoir plus sur l'exemple B", href: "/a-propos" },
        },
      ],
      note: "Prix fictifs, pour la démonstration.",
    },
    {
      blockType: "testimonials",
      title: "Des témoignages d'exemple",
      items: [
        { quote: "Citation fictive.", name: "Personne A.", role: "Rôle d'exemple" },
        { quote: "Autre citation fictive.", name: "Personne B." },
      ],
      note: "Témoignages fictifs.",
    },
    {
      blockType: "faq",
      anchor: "questions",
      title: "Questions d'exemple",
      items: [
        { question: "Cette page est-elle réelle ?", answer: "Non, c'est une démonstration." },
        { question: "Puis-je la modifier ?", answer: "Oui, depuis l'administration." },
      ],
    },
  ];
}
