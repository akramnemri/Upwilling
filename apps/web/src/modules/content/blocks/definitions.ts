import type { Block, Field } from "payload";

import {
  buttonField,
  displayFields,
  hrefField,
  iconField,
  imageField,
  introFields,
  listField,
  pointsField,
  textareaField,
  textField,
} from "./fields";
import { blockRichText } from "./rich-text";

/**
 * The page builder's blocks (Task 5.1): one per static section pattern of the design system, with the same props
 * (packages/design-system/react/sections.tsx). components/PageBlocks.tsx renders them. Not here, because their
 * content comes from other collections: news (Task 5.3), forms (5.4), documents (5.7), training catalogue (6.1).
 */

const noteField = (help: string): Field => textField("note", "Note sous le bloc", { help });

const cardFields: Field[] = [
  iconField,
  textField("title", "Titre", { required: true }),
  textareaField("text", "Texte", { required: true }),
];

const Hero: Block = {
  slug: "hero",
  interfaceName: "HeroBlock",
  labels: { singular: "Bandeau d'ouverture", plural: "Bandeaux d'ouverture" },
  fields: [
    textField("title", "Titre principal", {
      required: true,
      help: "La promesse de la page, sur deux lignes au maximum. Remplace le titre de la page à l'écran.",
    }),
    textareaField("lead", "Introduction", { required: true, help: "Une ou deux phrases." }),
    listField("actions", "Boutons", {
      one: "Bouton",
      many: "Boutons",
      min: 0,
      max: 2,
      help: "Deux au maximum. Le premier est mis en avant.",
      fields: [textField("label", "Texte", { required: true }), hrefField("href", "Lien", true)],
    }),
    pointsField("highlights", "Points de confiance", 0, 3),
    imageField(
      "image",
      "Image",
      "Facultatif. À droite du texte sur ordinateur, dessous sur téléphone.",
    ),
    {
      name: "announcement",
      label: "Annonce au-dessus du titre",
      type: "group",
      admin: { description: "Facultatif : laissez le texte vide pour ne pas afficher d'annonce." },
      fields: [
        textField("tag", "Étiquette", { help: "Par exemple « Nouveau »." }),
        textField("text", "Texte"),
        hrefField("href", "Lien", false),
      ],
    },
    displayFields(),
  ],
};

const RichText: Block = {
  slug: "richText",
  interfaceName: "RichTextBlock",
  labels: { singular: "Texte", plural: "Textes" },
  fields: [
    textField("eyebrow", "Surtitre", { help: "Facultatif. Quelques mots au-dessus du titre." }),
    textField("title", "Titre", { required: true }),
    { name: "text", label: "Texte", type: "richText", required: true, editor: blockRichText },
    displayFields(),
  ],
};

const Stats: Block = {
  slug: "stats",
  interfaceName: "StatsBlock",
  labels: { singular: "Chiffres clés", plural: "Chiffres clés" },
  fields: [
    textField("title", "Titre", { required: true }),
    {
      name: "hideTitle",
      label: "Masquer le titre à l'écran",
      type: "checkbox",
      defaultValue: false,
      admin: { description: "Les lecteurs d'écran le lisent toujours." },
    },
    listField("items", "Chiffres", {
      one: "Chiffre",
      many: "Chiffres",
      min: 2,
      max: 4,
      fields: [
        textField("value", "Chiffre", {
          required: true,
          help: "Tel qu'affiché : « 1 200 », « 94 % ».",
        }),
        textField("label", "Ce qu'il mesure", { required: true }),
      ],
    }),
    noteField("Facultatif. Source et date des chiffres."),
    displayFields(["surface", "muted", "primary"]),
  ],
};

const LogoStrip: Block = {
  slug: "logoStrip",
  interfaceName: "LogoStripBlock",
  labels: { singular: "Bande de technologies", plural: "Bandes de technologies" },
  fields: [
    textField("title", "Titre", { required: true }),
    {
      name: "hideTitle",
      label: "Masquer le titre à l'écran",
      type: "checkbox",
      defaultValue: false,
      admin: { description: "Les lecteurs d'écran le lisent toujours." },
    },
    listField("items", "Éléments", {
      one: "Élément",
      many: "Éléments",
      min: 3,
      max: 20,
      help: "Huit ou plus, de préférence. Du texte seulement : un logo de marque demande l'accord de son propriétaire.",
      fields: [textField("label", "Nom", { required: true }), iconField],
    }),
    displayFields(),
  ],
};

const PainPoints: Block = {
  slug: "painPoints",
  interfaceName: "PainPointsBlock",
  labels: { singular: "Situations vécues", plural: "Situations vécues" },
  fields: [
    ...introFields,
    listField("items", "Situations", {
      one: "Situation",
      many: "Situations",
      min: 2,
      max: 8,
      fields: cardFields,
    }),
    displayFields(),
  ],
};

const AudienceTracks: Block = {
  slug: "audienceTracks",
  interfaceName: "AudienceTracksBlock",
  labels: { singular: "Parcours au choix", plural: "Parcours au choix" },
  fields: [
    ...introFields,
    listField("tracks", "Parcours", {
      one: "Parcours",
      many: "Parcours",
      min: 2,
      max: 3,
      fields: [
        textField("label", "Étiquette", { help: "Facultatif. Par exemple « En ligne »." }),
        textField("title", "Titre", { required: true }),
        textareaField("text", "Texte", { required: true }),
        pointsField("points", "Avantages", 0, 6),
        buttonField("button", "Bouton"),
      ],
    }),
    displayFields(),
  ],
};

const Features: Block = {
  slug: "features",
  interfaceName: "FeaturesBlock",
  labels: { singular: "Grille d'atouts", plural: "Grilles d'atouts" },
  fields: [
    ...introFields,
    listField("items", "Atouts", {
      one: "Atout",
      many: "Atouts",
      min: 2,
      max: 9,
      fields: [
        ...cardFields,
        {
          name: "wide",
          label: "Carte large",
          type: "checkbox",
          defaultValue: false,
          admin: { description: "Occupe deux colonnes. Une ligne complète fait trois colonnes." },
        },
      ],
    }),
    displayFields(),
  ],
};

const Steps: Block = {
  slug: "steps",
  interfaceName: "StepsBlock",
  labels: { singular: "Étapes", plural: "Étapes" },
  fields: [
    ...introFields,
    listField("steps", "Étapes", {
      one: "Étape",
      many: "Étapes",
      min: 3,
      max: 5,
      help: "Numérotées automatiquement, dans l'ordre de la liste.",
      fields: [
        textField("title", "Titre", { required: true }),
        textareaField("text", "Texte", { required: true }),
        textField("deliverable", "Livrable", {
          help: "Facultatif. Ce que la personne reçoit à la fin de l'étape.",
        }),
      ],
    }),
    displayFields(),
  ],
};

const Pricing: Block = {
  slug: "pricing",
  interfaceName: "PricingBlock",
  labels: { singular: "Formules et tarifs", plural: "Formules et tarifs" },
  fields: [
    ...introFields,
    listField("tiers", "Formules", {
      one: "Formule",
      many: "Formules",
      min: 2,
      max: 4,
      help: "Affichage seulement : ces prix ne déclenchent aucun paiement.",
      fields: [
        textField("name", "Nom", { required: true }),
        textField("price", "Prix", {
          required: true,
          help: "Tel qu'affiché : « 490 € », « Sur devis ».",
        }),
        textField("period", "Après le prix", { help: "Facultatif. « par an », « par personne »." }),
        textareaField("description", "Description"),
        pointsField("points", "Ce qui est compris", 1, 10),
        buttonField("button", "Bouton"),
        {
          name: "highlighted",
          label: "Formule mise en avant",
          type: "checkbox",
          defaultValue: false,
          admin: { description: "Une seule par bloc. Porte la mention « Formule conseillée »." },
        },
      ],
    }),
    noteField("Facultatif. Taxes, conditions."),
    displayFields(),
  ],
};

const Testimonials: Block = {
  slug: "testimonials",
  interfaceName: "TestimonialsBlock",
  labels: { singular: "Témoignages", plural: "Témoignages" },
  fields: [
    ...introFields,
    listField("items", "Témoignages", {
      one: "Témoignage",
      many: "Témoignages",
      min: 1,
      max: 9,
      help: "Uniquement avec l'accord écrit de la personne citée.",
      fields: [
        textareaField("quote", "Citation", { required: true }),
        textField("name", "Nom affiché", {
          required: true,
          help: "Tel que la personne l'accepte, par exemple « Prénom N. ».",
        }),
        textField("role", "Rôle", {
          help: "Facultatif. Par exemple « Stagiaire, session de mars ».",
        }),
      ],
    }),
    noteField("Facultatif."),
    displayFields(),
  ],
};

const Faq: Block = {
  slug: "faq",
  interfaceName: "FaqBlock",
  labels: { singular: "Questions fréquentes", plural: "Questions fréquentes" },
  fields: [
    ...introFields,
    listField("items", "Questions", {
      one: "Question",
      many: "Questions",
      min: 1,
      max: 20,
      fields: [
        textField("question", "Question", { required: true }),
        textareaField("answer", "Réponse", { required: true }),
      ],
    }),
    displayFields(),
  ],
};

/** In the order the editor sees them when adding a block. */
export const PAGE_BLOCKS: Block[] = [
  Hero,
  RichText,
  Features,
  AudienceTracks,
  Steps,
  Stats,
  Pricing,
  PainPoints,
  Testimonials,
  Faq,
  LogoStrip,
];
