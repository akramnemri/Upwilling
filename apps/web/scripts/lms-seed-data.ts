import type { Payload } from "payload";

import type { Lesson } from "../src/payload-types";
import { SEED_PUBLIC, SEED_STAFF_PASSWORD, SEED_TRAINER } from "./seed-data";

export const SEED_TRAINER_B = {
  email: "formatrice.b@example.test",
  name: "Formatrice B (test)",
} as const;
export const SEED_OUTSIDER = {
  email: "non.inscrit@example.test",
  name: "Compte non inscrit (test)",
} as const;

async function userId(payload: Payload, email: string): Promise<number | undefined> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  return docs[0]?.id;
}

/** Trainer A's published course (public account enrolled) and trainer B's draft. The system acts: no user. */
export async function seedLms(payload: Payload, content: Lesson["content"]) {
  const tenants = await payload.find({
    collection: "tenants",
    where: { slug: { equals: "upwilling" } },
    overrideAccess: true,
  });
  const tenant = tenants.docs[0]!.id;
  const as = { overrideAccess: true, depth: 0 } as const;

  const trainerA = (await userId(payload, SEED_TRAINER.email))!;
  const learner = (await userId(payload, SEED_PUBLIC.email))!;
  // D5: a trainer reaches the academy through a site row, which grants no staff right.
  await payload.update({
    collection: "users",
    id: trainerA,
    data: { tenants: [{ tenant, role: "editor" }] },
    ...as,
  });
  const account = async (person: { email: string; name: string }, trainer: boolean) =>
    (await userId(payload, person.email)) ??
    (
      await payload.create({
        collection: "users",
        data: {
          ...person,
          password: SEED_STAFF_PASSWORD,
          roles: trainer ? ["trainer"] : [],
          tenants: trainer ? [{ tenant, role: "editor" }] : [],
          _verified: true,
        },
        ...as,
      })
    ).id;
  const trainerB = await account(SEED_TRAINER_B, true);
  const outsider = await account(SEED_OUTSIDER, false);

  const existing = await payload.find({ collection: "courses", sort: "id", ...as });
  if (existing.docs[0] !== undefined) {
    return { trainerA, trainerB, learner, outsider, courseA: existing.docs[0].id, created: false };
  }

  const build = async (title: string, trainer: number) => {
    const course = await payload.create({
      collection: "courses",
      data: { title, trainer, tenant, reviewStatus: "draft" },
      ...as,
    });
    const part = await payload.create({
      collection: "modules",
      data: { title: `${title} : module 1`, course: course.id, position: 1, tenant },
      ...as,
    });
    const lesson = await payload.create({
      collection: "lessons",
      data: {
        title: "Faire clignoter une LED avec un GPIO",
        module: part.id,
        position: 1,
        content,
        tenant,
      },
      ...as,
    });
    const text = Buffer.from("Fiche de démonstration (données synthétiques).\n");
    const file = await payload.create({
      collection: "course-files",
      data: { course: course.id, tenant },
      file: {
        data: text,
        mimetype: "text/plain",
        name: `fiche-cours-${course.id}.txt`,
        size: text.length,
      },
      ...as,
    });
    return { course: course.id, module: part.id, lesson: lesson.id, file: file.id };
  };

  const a = await build("Bases de l'embarqué (démonstration)", trainerA);
  const b = await build("Communication série (démonstration)", trainerB);
  // The download block needs the file's id, known only now.
  const resource = {
    type: "block",
    version: 2,
    format: "",
    fields: {
      id: "spike-resource-1",
      blockType: "resource",
      blockName: "",
      file: a.file,
      label: "Télécharger la fiche récapitulative",
    },
  };
  await payload.update({
    collection: "lessons",
    id: a.lesson,
    data: {
      content: { root: { ...content.root, children: [...content.root.children, resource] } },
    },
    ...as,
  });
  await payload.update({
    collection: "courses",
    id: a.course,
    data: { reviewStatus: "approved", _status: "published" },
    ...as,
  });
  await payload.create({
    collection: "enrollments",
    data: { user: learner, course: a.course, status: "active", tenant },
    ...as,
  });
  return {
    trainerA,
    trainerB,
    learner,
    outsider,
    created: true,
    courseA: a.course,
    moduleA: a.module,
    lessonA: a.lesson,
    fileA: a.file,
    courseB: b.course,
    moduleB: b.module,
    lessonB: b.lesson,
    fileB: b.file,
  };
}
