/**
 * Synthetic online courses of the academy (Task 8.1), one per trainer: a published one, whose first lesson uses every
 * block, and a draft. Called by seed-data.ts; safe to apply again. Acts as the system (overrideAccess, no user).
 */
import type { Payload } from "payload";
import sharp from "sharp";

import type { Lesson } from "../src/payload-types";
import { paragraphNode, richText } from "./seed-blocks-page";
import { SEED_TRAININGS } from "./seed-catalog";
import { pdfFile, syntheticPdf } from "./seed-documents";

export const SEED_COURSES = {
  published: { title: "Piloter une LED (démonstration)", training: SEED_TRAININGS[0]?.slug ?? "" },
  draft: {
    title: "Communiquer en série (démonstration)",
    training: SEED_TRAININGS[1]?.slug ?? "",
  },
} as const;

/** The published course: its modules and lessons, in order. */
export const SEED_OUTLINE = [
  { module: "Découvrir la carte", lessons: ["Faire clignoter une LED", "Lire un bouton"] },
  { module: "Aller plus loin", lessons: ["Utiliser une interruption"] },
] as const;

type LessonNode = Lesson["content"]["root"]["children"][number];

/** A block as the lesson editor stores it. */
export const lessonBlock = (blockType: string, fields: Record<string, unknown>): LessonNode => ({
  type: "block",
  version: 2,
  format: "",
  fields: { id: `seed-${blockType}`, blockName: "", blockType, ...fields },
});

/** A plain blue PNG. */
export async function syntheticPng(name: string) {
  const data = await sharp({
    create: { width: 640, height: 360, channels: 3, background: { r: 30, g: 64, b: 175 } },
  })
    .png()
    .toBuffer();
  return { data, mimetype: "image/png", name, size: data.length };
}

const everyBlock = (image: number, handout: number): Lesson["content"] =>
  richText([
    paragraphNode("Dans cette leçon de démonstration, vous faites clignoter une LED."),
    lessonBlock("callout", {
      kind: "info",
      text: "La carte est fictive : les noms de registres sont inventés.",
    }),
    lessonBlock("figure", {
      file: image,
      alt: "Schéma de démonstration (fond bleu)",
      caption: "La LED est reliée à la broche 5.",
    }),
    lessonBlock("code", {
      language: "c",
      filename: "main.c",
      code: "while (1) {\n    PORTA->OUT ^= (1u << 5);\n    delay_ms(500);\n}",
    }),
    lessonBlock("video", {
      title: "Présentation de la carte",
      url: "https://www.youtube.com/watch?v=exemple-000",
    }),
    lessonBlock("resource", { file: handout, label: "Télécharger la fiche récapitulative" }),
    lessonBlock("vlab", { title: "Essayer sur une carte à distance" }),
  ]);

/** Creates both courses unless one exists, and gives `learner` access to the published one. Returns whether anything was created. */
export async function seedCourses(
  payload: Payload,
  tenant: number,
  trainers: Record<keyof typeof SEED_COURSES, number>,
  learner: { id: number; email: string },
): Promise<boolean> {
  const existing = await payload.count({ collection: "courses", overrideAccess: true });
  if (existing.totalDocs > 0) {
    return false;
  }
  const published = await createCourse(payload, tenant, trainers.published, "published");
  const image = await payload.create({
    collection: "course-files",
    data: { course: published, tenant },
    file: await syntheticPng("schema-led-demonstration.png"),
    overrideAccess: true,
  });
  const handout = await payload.create({
    collection: "course-files",
    data: { course: published, tenant },
    file: pdfFile("fiche-led-demonstration.pdf", syntheticPdf("Fiche de demonstration")),
    overrideAccess: true,
  });
  for (const { module: title, lessons } of SEED_OUTLINE) {
    const parent = await payload.create({
      collection: "modules",
      data: { title, course: published, tenant },
      draft: true,
      overrideAccess: true,
    });
    for (const lesson of lessons) {
      await payload.create({
        collection: "lessons",
        data: {
          title: lesson,
          module: parent.id,
          content:
            lesson === SEED_OUTLINE[0].lessons[0]
              ? everyBlock(image.id, handout.id)
              : richText([paragraphNode("Leçon de démonstration, contenu fictif.")]),
          tenant,
        },
        draft: true,
        overrideAccess: true,
      });
    }
  }
  await payload.update({
    collection: "courses",
    id: published,
    data: { _status: "published" },
    overrideAccess: true,
  });

  // Already opened: no invitation leaves. The academy's switch, off by default, still decides (Task 8.2).
  await payload.create({
    collection: "enrollments",
    data: {
      email: learner.email,
      learner: learner.id,
      claimedAt: new Date().toISOString(),
      course: published,
      status: "active",
      origin: "manager",
      tenant,
    },
    overrideAccess: true,
  });

  const draft = await createCourse(payload, tenant, trainers.draft, "draft");
  const parent = await payload.create({
    collection: "modules",
    data: { title: "Le port série", course: draft, tenant },
    draft: true,
    overrideAccess: true,
  });
  await payload.create({
    collection: "lessons",
    data: {
      title: "Envoyer un premier message",
      module: parent.id,
      content: richText([paragraphNode("Leçon de démonstration, en préparation.")]),
      tenant,
    },
    draft: true,
    overrideAccess: true,
  });
  return true;
}

async function createCourse(
  payload: Payload,
  tenant: number,
  trainer: number,
  key: keyof typeof SEED_COURSES,
): Promise<number> {
  const { title, training: slug } = SEED_COURSES[key];
  const training = await payload.find({
    collection: "trainings",
    where: { and: [{ tenant: { equals: tenant } }, { slug: { equals: slug } }] },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  });
  const trainingId = training.docs[0]?.id;
  if (trainingId === undefined) {
    throw new Error(`Seed: the training ${slug} must exist before its course.`);
  }
  const course = await payload.create({
    collection: "courses",
    data: {
      title,
      summary: "Cours inventé pour la démonstration.",
      training: trainingId,
      trainer,
      tenant,
    },
    draft: true,
    depth: 0,
    overrideAccess: true,
  });
  return course.id;
}
