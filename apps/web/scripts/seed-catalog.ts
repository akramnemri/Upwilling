/**
 * Synthetic catalogue of the academy (Task 6.1): trainings and trainer profiles that nobody could take for real
 * ones (« démonstration » in every title, invented names). Called by `seed` in seed-data.ts, with the same rules:
 * existing records are left untouched, and it acts as the system (overrideAccess, no user).
 */
import type { Payload } from "payload";

import type { Training, TrainerProfile } from "../src/payload-types";

type RichText = Training["programme"];

export const SEED_TRAINERS = {
  camille: {
    slug: "camille-exemple",
    name: "Camille Exemple (démonstration)",
    headline: "Linux embarqué et Yocto",
    status: "published",
  },
  alex: {
    slug: "alex-specimen",
    name: "Alex Spécimen (démonstration)",
    headline: "Temps réel et langage C",
    status: "published",
  },
  /** Never published: their name must not appear anywhere on the site. */
  dominique: {
    slug: "dominique-brouillon",
    name: "Dominique Brouillon (démonstration)",
    headline: "Profil non publié",
    status: "draft",
  },
} as const;

type TrainerKey = keyof typeof SEED_TRAINERS;

type SeedTraining = Pick<
  Training,
  "slug" | "title" | "theme" | "level" | "format" | "durationHours"
> & {
  /** Null: « sur devis ». */
  priceExclTaxCents: number | null;
  trainer: TrainerKey | null;
  status: "published" | "draft";
};

const training = (
  slug: string,
  title: string,
  [theme, level, format]: [Training["theme"], Training["level"], Training["format"]],
  durationHours: number,
  priceExclTaxCents: number | null,
  trainer: TrainerKey | null,
  status: "published" | "draft" = "published",
): SeedTraining => ({
  slug,
  title: `${title} (démonstration)`,
  theme,
  level,
  format,
  durationHours,
  priceExclTaxCents,
  trainer,
  status,
});

/** Eleven published trainings (two catalogue pages) and one draft. */
export const SEED_TRAININGS: readonly SeedTraining[] = [
  training(
    "linux-embarque-bases",
    "Linux embarqué, les bases",
    ["embeddedLinux", "beginner", "onSite"],
    21,
    180_000,
    "camille",
  ),
  training(
    "linux-embarque-pilotes",
    "Écrire un pilote Linux",
    ["embeddedLinux", "advanced", "onSite"],
    28,
    260_000,
    "camille",
  ),
  training(
    "linux-embarque-demarrage",
    "Démarrage et chargeurs d’amorçage",
    ["embeddedLinux", "intermediate", "remote"],
    14,
    120_000,
    "dominique",
  ),
  training(
    "linux-embarque-securite",
    "Sécuriser un système Linux embarqué",
    ["embeddedLinux", "advanced", "hybrid"],
    14,
    null,
    null,
  ),
  training(
    "yocto-premiers-pas",
    "Yocto, premiers pas",
    ["buildSystems", "beginner", "remote"],
    14,
    125_050,
    "camille",
  ),
  training(
    "yocto-avance",
    "Yocto avancé",
    ["buildSystems", "advanced", "onSite"],
    21,
    null,
    "camille",
  ),
  training(
    "buildroot-pratique",
    "Buildroot en pratique",
    ["buildSystems", "intermediate", "hybrid"],
    14,
    110_000,
    null,
  ),
  training(
    "temps-reel-concepts",
    "Concepts du temps réel",
    ["realTime", "beginner", "remote"],
    7,
    65_000,
    "alex",
  ),
  training(
    "temps-reel-rtos",
    "Programmer avec un RTOS",
    ["realTime", "intermediate", "onSite"],
    21,
    190_000,
    "alex",
  ),
  training(
    "langage-c-embarque",
    "Langage C pour l’embarqué",
    ["programming", "beginner", "onSite"],
    35,
    240_000,
    "alex",
  ),
  training(
    "cpp-moderne-embarque",
    "C++ moderne pour l’embarqué",
    ["programming", "intermediate", "remote"],
    3.5,
    45_000,
    "alex",
  ),
  training(
    "formation-non-publiee",
    "Formation non publiée",
    ["realTime", "advanced", "hybrid"],
    14,
    null,
    "alex",
    "draft",
  ),
];

/** Creates what is missing; returns whether anything was created. */
export async function seedCatalog(payload: Payload, academyId: number): Promise<boolean> {
  let created = false;
  const trainerIds = {} as Record<TrainerKey, number>;
  for (const key of Object.keys(SEED_TRAINERS) as TrainerKey[]) {
    const { status, ...profile } = SEED_TRAINERS[key];
    const existing = await payload.find({
      collection: "trainer-profiles",
      where: { and: [{ tenant: { equals: academyId } }, { slug: { equals: profile.slug } }] },
      depth: 0,
      limit: 1,
      overrideAccess: true,
    });
    let id = existing.docs[0]?.id;
    if (id === undefined) {
      const trainer = await payload.create({
        collection: "trainer-profiles",
        data: {
          ...profile,
          expertise: ["Linux", "Langage C", "Pédagogie"],
          bio: seedText(["Profil inventé pour la démonstration : cette personne n’existe pas."]),
          tenant: academyId,
          _status: status,
        },
        depth: 0,
        overrideAccess: true,
      });
      id = trainer.id;
      created = true;
    }
    trainerIds[key] = id;
  }

  for (const { status, trainer, priceExclTaxCents, ...fields } of SEED_TRAININGS) {
    const existing = await payload.count({
      collection: "trainings",
      where: { and: [{ tenant: { equals: academyId } }, { slug: { equals: fields.slug } }] },
      overrideAccess: true,
    });
    if (existing.totalDocs > 0) {
      continue;
    }
    await payload.create({
      collection: "trainings",
      data: {
        ...fields,
        summary:
          "Formation inventée pour la démonstration. Le contenu, la durée et le prix sont fictifs.",
        onQuote: priceExclTaxCents === null,
        priceExclTaxCents,
        objectives: seedText([
          "Comprendre les notions essentielles.",
          "Les appliquer sur un exemple simple.",
        ]),
        programme: seedText([
          "Première partie : découverte.",
          "Seconde partie : travaux pratiques.",
        ]),
        prerequisites: seedText(["Aucun prérequis (démonstration)."]),
        trainer: trainer === null ? null : trainerIds[trainer],
        tenant: academyId,
        _status: status,
      },
      depth: 0,
      overrideAccess: true,
    });
    created = true;
  }
  return (await seedSessions(payload, academyId)) || created;
}

/** Upcoming sessions of one training: one with seats, one with a single seat to try the waitlist (Task 6.2). */
export const SEED_SESSION_TRAINING = "linux-embarque-bases";
const SEED_SESSIONS = [
  { inDays: 30, capacity: 10, location: "Paris 12e (démonstration)", status: "open" },
  { inDays: 60, capacity: 1, location: "À distance (démonstration)", status: "open" },
  { inDays: 90, capacity: 8, location: "Session non publiée (démonstration)", status: "draft" },
] as const;

/** Dates are counted from today, so a fresh seed always has sessions to come. */
async function seedSessions(payload: Payload, academyId: number): Promise<boolean> {
  const existing = await payload.count({ collection: "public-sessions", overrideAccess: true });
  const training = await payload.find({
    collection: "trainings",
    where: {
      and: [{ tenant: { equals: academyId } }, { slug: { equals: SEED_SESSION_TRAINING } }],
    },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  });
  const trainingId = training.docs[0]?.id;
  if (existing.totalDocs > 0 || trainingId === undefined) {
    return false;
  }
  for (const { inDays, ...fields } of SEED_SESSIONS) {
    const day = new Date();
    day.setUTCDate(day.getUTCDate() + inDays);
    await payload.create({
      collection: "public-sessions",
      data: {
        ...fields,
        training: trainingId,
        startsAt: new Date(day.setUTCHours(8, 0, 0, 0)).toISOString(),
        startsAt_tz: "Europe/Paris",
        endsAt: new Date(day.setUTCHours(16, 0, 0, 0)).toISOString(),
        endsAt_tz: "Europe/Paris",
        tenant: academyId,
      },
      depth: 0,
      overrideAccess: true,
    });
  }
  return true;
}

/** Lexical rich text, one paragraph per line, the shape Payload's editor stores. */
export function seedText(lines: readonly string[]): RichText & TrainerProfile["bio"] {
  return {
    root: {
      type: "root",
      format: "",
      indent: 0,
      version: 1,
      direction: "ltr",
      children: lines.map((text) => ({
        type: "paragraph",
        format: "",
        indent: 0,
        version: 1,
        direction: "ltr",
        textFormat: 0,
        textStyle: "",
        children: [
          { type: "text", text, format: 0, style: "", mode: "normal", detail: 0, version: 1 },
        ],
      })),
    },
  };
}
