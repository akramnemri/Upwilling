import { REST_GET } from "@payloadcms/next/routes";
import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { paragraphNode, richText } from "../../scripts/seed-blocks-page";
import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { lessonBlock } from "../../scripts/seed-courses";
import {
  SEED_ADMIN,
  SEED_OTHER_TRAINER,
  SEED_PUBLIC,
  SEED_STAFF,
  SEED_STAFF_PASSWORD,
  SEED_TRAINER,
  seed,
} from "../../scripts/seed-data";
import { pdfFile } from "../../scripts/seed-documents";
import { applyOrderToCompanySeats } from "../../src/modules/catalog/services/company-order-payment";
import { inTransaction } from "../../src/modules/commerce/services/transaction";
import { courseFileHref } from "../../src/modules/lms/enrollments/definitions";
import { ENROLLMENT_MESSAGES } from "../../src/modules/lms/enrollments/hooks";
import { serveCourseFile } from "../../src/modules/lms/server/serve-course-file";
import { claimEnrollment } from "../../src/modules/lms/services/claim-enrollment";
import {
  followedCourseFiles,
  followedCourseIds,
} from "../../src/modules/lms/services/course-access";
import {
  anonymizeEnrollments,
  closeEndedEnrollments,
  eraseUnusedEnrollments,
  exportEnrollments,
} from "../../src/modules/lms/services/enrollment-data";
import {
  findFollowedFile,
  findFollowedLesson,
} from "../../src/modules/lms/services/followed-content";
import { inviteParticipants } from "../../src/modules/lms/services/order-enrollments";
import config from "../../src/payload.config";
import type { Enrollment } from "../../src/payload-types";
import { findActingUser, loadSiteIds, type ActingUser, type Site } from "./support";

// Access to the online courses (Task 8.2, AC-03, AC-13): who follows what and when, the personal link, the company orders.
const request = vi.hoisted(() => ({ host: "", ip: "203.0.113.8" }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host, "x-real-ip": request.ip })),
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        browser.cookies.has(name) ? { value: browser.cookies.get(name) } : undefined,
      set: (name: string, value: string, options: unknown) => {
        browser.cookies.set(name, value);
        browser.options.set(name, options);
      },
      delete: ({ name }: { name: string }) => browser.cookies.delete(name),
    }),
}));
const browser = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  options: new Map<string, unknown>(),
}));
const acting = vi.hoisted((): { user: unknown } => ({ user: null }));
vi.mock("../../src/modules/core/accounts/session", () => ({
  currentUser: () => Promise.resolve(acting.user),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
const { claimCourseAction } = await import("../../src/modules/lms/server/actions");
const linkRoute = await import("../../src/app/(frontend)/compte/cours/lien/route");
const { pathAfterLogin } = await import("../../src/modules/core/accounts/return-path");
const fileRoute = await import("../../src/app/(frontend)/compte/cours/fichier/[id]/route");

type Who = "admin" | "manager" | "editor" | "trainer" | "otherTrainer" | "volunteer" | "learner";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const system = { overrideAccess: true, depth: 0 } as const;

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
const who = {} as Record<Who, ActingUser>;
let training = 0;
/** A published course: one lesson online that shows a file, one held back with a file of its own. */
const course = { id: 0, module: 0, lesson: 0, file: 0, heldBack: 0, hiddenFile: 0 };
const sent: { to: string; text: string }[] = [];

const as = (name: Who) => ({ user: who[name], overrideAccess: false, depth: 0 }) as const;
const setSwitch = (onlineCourses: boolean) =>
  payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: { features: { onlineCourses } },
    overrideAccess: true,
  });
const drizzle = () =>
  (payload.db as unknown as { drizzle: { execute: (query: unknown) => Promise<unknown> } }).drizzle;

async function newAccount(email: string, data: Record<string, unknown> = {}): Promise<ActingUser> {
  await payload.create({
    collection: "users",
    data: { email, password: SEED_STAFF_PASSWORD, _verified: true, ...data },
    disableVerificationEmail: true,
    ...system,
  });
  return findActingUser(payload, email);
}

async function newCourse(title: string) {
  const tenant = tenantId.upwilling;
  const { id } = await payload.create({
    collection: "courses",
    data: { title, training, trainer: who.trainer.id, tenant },
    draft: true,
    ...system,
  });
  const part = await payload.create({
    collection: "modules",
    data: { title: "Module", course: id, tenant },
    draft: true,
    ...system,
  });
  const newFile = async (name: string) =>
    (
      await payload.create({
        collection: "course-files",
        data: { course: id, tenant },
        file: pdfFile(`${name}-${String(id)}.pdf`),
        ...system,
      })
    ).id;
  const newLesson = async (name: string, file: number, heldBack: boolean) =>
    (
      await payload.create({
        collection: "lessons",
        data: {
          title: name,
          module: part.id,
          content: richText([
            paragraphNode(name),
            lessonBlock("resource", { file, label: "Fiche" }),
          ]),
          heldBack,
          tenant,
        },
        draft: true,
        ...system,
      })
    ).id;
  const file = await newFile("en-ligne");
  const hiddenFile = await newFile("en-preparation");
  const lesson = await newLesson("Leçon en ligne", file, false);
  const heldBack = await newLesson("Leçon retenue", hiddenFile, true);
  await payload.update({
    collection: "courses",
    id,
    data: { _status: "published" },
    ...system,
  });
  return { id, module: part.id, lesson, file, heldBack, hiddenFile };
}

const add = (email: string, data: Partial<Enrollment> = {}, name: Who = "manager") =>
  payload.create({
    collection: "enrollments",
    data: { email, course: course.id, tenant: tenantId.upwilling, ...data } as Enrollment,
    ...as(name),
  });
const change = (id: number, data: Record<string, unknown>, name: Who = "manager") =>
  payload.update({ collection: "enrollments", id, data, ...as(name) });
const read = (id: number) => payload.findByID({ collection: "enrollments", id, ...system });
const allOf = async (where = {}) =>
  (
    await payload.find({
      collection: "enrollments",
      where,
      sort: "id",
      pagination: false,
      ...system,
    })
  ).docs;

/** Runs the worker's emails and gives the secret of the last link sent to this address. */
async function linkFor(email: string): Promise<string> {
  await payload.jobs.run({ limit: 100 });
  const text = sent.filter(({ to }) => to === email).at(-1)?.text ?? "";
  const token = /\/compte\/cours\/lien\?token=([0-9a-f]{64})/.exec(text)?.[1];
  if (token === undefined) {
    throw new Error(`no link sent to ${email}`);
  }
  return token;
}
/** An open access, as if the person had used the link; dates may then be anything. */
async function follow(
  user: ActingUser,
  data: Partial<Enrollment> = {},
  target = course.id,
): Promise<number> {
  const { id } = (await payload.db.create({
    collection: "enrollments",
    data: {
      email: user.email,
      course: target,
      learner: user.id,
      status: "active",
      origin: "manager",
      startsAt: new Date(Date.now() - DAY).toISOString(),
      claimedAt: new Date(Date.now() - DAY).toISOString(),
      tenant: tenantId.upwilling,
      ...data,
    },
  })) as Enrollment;
  return id;
}

/** Every way in, for one person: the page, the download, Payload's own API for each collection, drafts and files included. */
async function reaches(user: ActingUser | null) {
  const mine = user ?? undefined;
  const api = async (collection: "courses" | "modules" | "lessons" | "course-files", id: number) =>
    (
      await payload.findByID({
        collection,
        id,
        ...(mine === undefined ? {} : { user: mine }),
        overrideAccess: false,
        depth: 0,
        disableErrors: true,
      })
    )?.id === id;
  const { filename } = await payload.findByID({
    collection: "course-files",
    id: course.file,
    ...system,
  });
  return {
    page:
      user !== null && (await findFollowedLesson(payload, user, String(course.lesson))) !== null,
    download: (await serveCourseFile(payload, user, String(course.file), "GET")).status === 200,
    courses: await api("courses", course.id),
    modules: await api("modules", course.module),
    lessons: await api("lessons", course.lesson),
    files: await api("course-files", course.file),
    fileAddress: (await rest(user, `course-files/file/${String(filename)}`)).status === 200,
  };
}
const everything = (value: boolean) => ({
  page: value,
  download: value,
  courses: value,
  modules: value,
  lessons: value,
  files: value,
  fileAddress: value,
});

const tokens = new Map<number, string>();
/** A real request to Payload's REST API on the admin's host. */
async function rest(user: ActingUser | null, address: string): Promise<Response> {
  if (user !== null && !tokens.has(user.id)) {
    const { token } = await payload.login({
      collection: "users",
      data: { email: user.email, password: SEED_STAFF_PASSWORD },
    });
    tokens.set(user.id, token ?? "");
  }
  return REST_GET(config)(
    new Request(`http://admin.localhost:3000/api/${address}`, {
      headers: user === null ? {} : { Authorization: `JWT ${tokens.get(user.id) ?? ""}` },
    }),
    { params: Promise.resolve({ slug: (address.split("?")[0] ?? "").split("/") }) },
  );
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  vi.spyOn(payload, "sendEmail").mockImplementation((message) => {
    const { to, text } = message as { to: string; text: string };
    sent.push({ to, text });
    return Promise.resolve();
  });
  who.admin = await findActingUser(payload, SEED_ADMIN.email);
  who.manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
  who.volunteer = await findActingUser(payload, SEED_STAFF.careerboost.email);
  who.trainer = await findActingUser(payload, SEED_TRAINER.email);
  who.otherTrainer = await findActingUser(payload, SEED_OTHER_TRAINER.email);
  who.learner = await findActingUser(payload, SEED_PUBLIC.email);
  who.editor = await newAccount("redacteur.academie@example.test", {
    roles: ["staff"],
    tenants: [{ tenant: tenantId.upwilling, role: "editor" }],
  });
  const { docs } = await payload.find({
    collection: "trainings",
    where: { slug: { equals: SEED_SESSION_TRAINING } },
    ...system,
  });
  training = docs[0]?.id ?? 0;
  Object.assign(course, await newCourse("Cours suivi"));
}, 120_000);

beforeEach(async () => {
  request.host = "upwilling.localhost:3000";
  acting.user = who.learner;
  browser.cookies.clear();
  sent.length = 0;
  await setSwitch(true);
  for (const collection of ["enrollments", "payload-jobs"] as const) {
    await payload.db.deleteMany({ collection, where: { id: { exists: true } } });
  }
  await drizzle().execute(sql`DELETE FROM "rate_limits"`);
});

afterAll(async () => {
  await payload.destroy();
});

describe("following a course", () => {
  it("opens the published course, by every way in", async () => {
    await follow(who.learner);
    expect(await reaches(who.learner)).toEqual(everything(true));
  });

  it("without an access: nothing, for a visitor, a public account, staff or another trainer", async () => {
    await follow(who.learner);
    const stranger = await findActingUser(payload, SEED_OTHER_TRAINER.email);
    for (const user of [null, stranger, who.editor, who.volunteer]) {
      expect(await reaches(user), user?.email).toEqual(everything(false));
    }
  });

  it("an access to another course opens nothing here", async () => {
    const other = await newCourse("Autre cours");
    await follow(who.learner, {}, other.id);
    expect(await reaches(who.learner)).toEqual(everything(false));
    expect(await findFollowedLesson(payload, who.learner, String(other.lesson))).not.toBeNull();
  });

  it.each<[string, Partial<Enrollment>]>([
    ["not started", { startsAt: new Date(Date.now() + HOUR).toISOString() }],
    [
      "past its end, though nothing marked it yet",
      { endsAt: new Date(Date.now() - 1000).toISOString() },
    ],
    ["ended", { status: "ended" }],
    ["withdrawn", { status: "withdrawn" }],
    ["invited", { status: "invited" }],
  ])("%s: nothing", async (_name, data) => {
    await follow(who.learner, data);
    expect(await reaches(who.learner)).toEqual(everything(false));
  });

  it("leaves the language of the request alone: the admin redirects without end otherwise", async () => {
    await follow(who.learner);
    await inTransaction(payload, async (req) => {
      req.user = who.learner;
      req.locale = "fr";
      const fallback = req.fallbackLocale;
      expect(await followedCourseFiles(req)).not.toBe(false);
      expect(req.locale).toBe("fr");
      expect(req.fallbackLocale).toEqual(fallback);
    });
  });

  it("the start is included, the end is not", async () => {
    const start = new Date("2027-03-01T08:00:00.000Z");
    const end = new Date("2027-04-01T08:00:00.000Z");
    await follow(who.learner, { startsAt: start.toISOString(), endsAt: end.toISOString() });
    const follows = (now: Date) =>
      inTransaction(payload, async (req) => {
        req.user = who.learner;
        return (await followedCourseIds(req, now)).length === 1;
      });
    expect(await follows(new Date(start.getTime() - 1))).toBe(false);
    expect(await follows(start)).toBe(true);
    expect(await follows(new Date(end.getTime() - 1))).toBe(true);
    expect(await follows(end)).toBe(false);
  });

  it("the academy's switch closes everything at once, and gives it back", async () => {
    await follow(who.learner);
    await setSwitch(false);
    expect(await reaches(who.learner)).toEqual(everything(false));
    await setSwitch(true);
    expect(await reaches(who.learner)).toEqual(everything(true));
  });

  it("the association's site has none of it", async () => {
    await follow(who.learner);
    const context = { params: Promise.resolve({ id: String(course.file) }) };
    const get = () => fileRoute.GET(new Request("http://x.test"), context);
    expect((await get()).status).toBe(200);
    for (const host of ["careerboost.localhost:3000", "admin.localhost:3000", "autre.test"]) {
      request.host = host;
      await expect(get(), host).rejects.toThrow("NOT_FOUND");
      await expect(claimCourseAction(), host).rejects.toThrow("NOT_FOUND");
      await expect(linkRoute.GET(new Request("http://x.test")), host).rejects.toThrow("NOT_FOUND");
    }
  });

  it("reads only: no version, no change, no access of anybody", async () => {
    const enrollment = await follow(who.learner);
    for (const [collection, id] of [
      ["courses", course.id],
      ["modules", course.module],
      ["lessons", course.lesson],
      ["course-files", course.file],
      ["enrollments", enrollment],
    ] as const) {
      const target = { collection, id, ...as("learner") };
      await expect(payload.update({ ...target, data: {} }), collection).rejects.toThrow();
      await expect(payload.delete(target), collection).rejects.toThrow();
    }
    for (const collection of ["courses", "modules", "lessons"] as const) {
      await expect(payload.findVersions({ collection, ...as("learner") })).rejects.toThrow();
    }
    await expect(payload.find({ collection: "enrollments", ...as("learner") })).rejects.toThrow();
  });
});

describe("what is not online", () => {
  it("a lesson never published, and its file, do not exist for the learner", async () => {
    await follow(who.learner);
    expect(await findFollowedLesson(payload, who.learner, String(course.heldBack))).toBeNull();
    expect(await findFollowedFile(payload, who.learner, String(course.hiddenFile))).toBeNull();
    for (const address of [
      `lessons/${String(course.heldBack)}`,
      `lessons/${String(course.heldBack)}?draft=true`,
      `course-files/${String(course.hiddenFile)}`,
    ]) {
      expect((await rest(who.learner, address)).status, address).toBe(404);
    }
    const list = async (address: string) =>
      ((await (await rest(who.learner, address)).json()) as { docs: { id: number }[] }).docs.map(
        ({ id }) => id,
      );
    expect(await list("lessons?draft=true")).toEqual([course.lesson]);
    expect(await list("course-files")).toEqual([course.file]);
  });

  it("a change being prepared stays invisible, even when asked for", async () => {
    const own = await newCourse("Cours modifié");
    await follow(who.learner, {}, own.id);
    await payload.update({
      collection: "lessons",
      id: own.lesson,
      data: { title: "Titre secret" },
      ...as("trainer"),
    });
    for (const query of ["", "?draft=true", "?draft=true&depth=2"]) {
      const response = await rest(who.learner, `lessons/${String(own.lesson)}${query}`);
      expect(await response.text(), query).not.toContain("Titre secret");
    }
    const drafts = await rest(who.learner, "lessons?draft=true&depth=2");
    expect(await drafts.text()).not.toContain("Titre secret");
    expect((await findFollowedLesson(payload, who.learner, String(own.lesson)))?.title).toBe(
      "Leçon en ligne",
    );
  });

  it("an unpublished course closes for its learners", async () => {
    const own = await newCourse("Cours retiré");
    await follow(who.learner, {}, own.id);
    expect(await findFollowedLesson(payload, who.learner, String(own.lesson))).not.toBeNull();
    await payload.update({
      collection: "courses",
      id: own.id,
      data: { _status: "draft" },
      ...system,
    });
    expect(await findFollowedLesson(payload, who.learner, String(own.lesson))).toBeNull();
    expect(await findFollowedFile(payload, who.learner, String(own.file))).toBeNull();
  });
});

describe("a file", () => {
  it("is sent without any copy kept, and is linked to our own address", async () => {
    await follow(who.learner);
    const response = await serveCourseFile(payload, who.learner, String(course.file), "GET");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(
      Buffer.from(await response.arrayBuffer())
        .subarray(0, 5)
        .toString(),
    ).toBe("%PDF-");
    expect(courseFileHref(course.file)).toBe(`/compte/cours/fichier/${String(course.file)}`);
    const head = await serveCourseFile(payload, who.learner, String(course.file), "HEAD");
    expect([head.status, await head.text()]).toEqual([200, ""]);
  });

  it("answers the same 404 for no such file and a forged number", async () => {
    await follow(who.learner);
    for (const id of ["999999", "0", "abc", "1 or 1=1", `${String(course.file)}.pdf`]) {
      const response = await serveCourseFile(payload, who.learner, id, "GET");
      expect(response.status, id).toBe(404);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });
});

describe("who manages the accesses", () => {
  it("the academy's managers write them; trainers read those of their courses; others nothing", async () => {
    const { id } = await add("personne@example.test");
    const find = (name: Who) => payload.find({ collection: "enrollments", ...as(name) });
    for (const name of ["admin", "manager", "trainer"] as const) {
      expect(
        (await find(name)).docs.map((doc) => doc.id),
        name,
      ).toEqual([id]);
    }
    expect((await find("otherTrainer")).docs).toEqual([]);
    for (const name of ["editor", "volunteer", "learner"] as const) {
      await expect(find(name), name).rejects.toThrow();
    }
    for (const name of ["trainer", "editor", "volunteer", "learner"] as const) {
      await expect(add("intrus@example.test", {}, name), name).rejects.toThrow();
      await expect(change(id, { status: "withdrawn" }, name), name).rejects.toThrow();
    }
    await expect(
      payload.delete({ collection: "enrollments", id, ...as("manager") }),
    ).rejects.toThrow();
  });

  it("nobody reads or searches the fingerprint of a link", async () => {
    await add("personne@example.test");
    await linkFor("personne@example.test");
    const [stored] = await allOf();
    expect(stored?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    const body = await (await rest(who.manager, "enrollments?depth=0")).text();
    expect(body).toContain("personne@example.test");
    expect(body).not.toContain(stored?.tokenHash);
    await expect(
      payload.find({
        collection: "enrollments",
        where: { tokenHash: { like: "a" } },
        ...as("manager"),
      }),
    ).rejects.toThrow();
  });

  it("a request cannot choose the account, the origin or the opening", async () => {
    const { id } = await add(" Personne@Example.test ", {
      status: "active",
      origin: "order",
      learner: who.learner.id,
      claimedAt: new Date().toISOString(),
      tokenHash: "f".repeat(64),
    });
    expect(await read(id)).toMatchObject({
      email: "personne@example.test",
      status: "invited",
      origin: "manager",
      learner: null,
      claimedAt: null,
      tokenHash: null,
    });
    await expect(change(id, { status: "active" })).rejects.toThrow(ENROLLMENT_MESSAGES.status);
  });

  it("belongs to the academy, and refuses an end before the start", async () => {
    await expect(
      add("a@example.test", { tenant: tenantId.careerboost }, "admin"),
    ).rejects.toThrow();
    const startsAt = new Date(Date.now() + DAY).toISOString();
    await expect(add("a@example.test", { startsAt, endsAt: startsAt })).rejects.toThrow(
      ENROLLMENT_MESSAGES.dates,
    );
  });

  it("one invitation per person and course, also under a double click", async () => {
    await add("double@example.test");
    await expect(add("DOUBLE@example.test")).rejects.toThrow(ENROLLMENT_MESSAGES.duplicate);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => add("simultane@example.test")),
    );
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  });

  it("extends an ended access, which opens again, and withdraws for good", async () => {
    const id = await follow(who.learner, { endsAt: new Date(Date.now() - HOUR).toISOString() });
    expect(await closeEndedEnrollments(payload)).toBe(1);
    expect((await read(id)).status).toBe("ended");
    await change(id, { endsAt: new Date(Date.now() + DAY).toISOString() });
    expect((await read(id)).status).toBe("active");
    expect(await reaches(who.learner)).toEqual(everything(true));

    await change(id, { status: "withdrawn" });
    expect(await reaches(who.learner)).toEqual(everything(false));
    await expect(change(id, { endsAt: null })).rejects.toThrow(ENROLLMENT_MESSAGES.final);
  });

  it("cannot reopen an old access next to a running one, nor change the address of an open one", async () => {
    const old = await follow(who.learner, {
      status: "ended",
      endsAt: new Date(Date.now() - HOUR).toISOString(),
    });
    const running = await follow(who.learner);
    await expect(change(old, { endsAt: null })).rejects.toThrow(ENROLLMENT_MESSAGES.duplicate);
    await expect(change(running, { email: "autre@example.test" })).rejects.toThrow(
      ENROLLMENT_MESSAGES.email,
    );
  });

  it("promises no email while the courses are closed, but still withdraws", async () => {
    const { id } = await add("personne@example.test");
    await setSwitch(false);
    await expect(add("autre@example.test")).rejects.toThrow(ENROLLMENT_MESSAGES.closed);
    await expect(change(id, { resendLink: true })).rejects.toThrow(ENROLLMENT_MESSAGES.closed);
    await payload.jobs.run({ limit: 10 });
    expect(sent).toEqual([]);
    await change(id, { status: "withdrawn" });
    expect((await read(id)).status).toBe("withdrawn");
  });

  it("a course somebody follows cannot be deleted", async () => {
    const own = await newCourse("Cours gardé");
    await follow(who.learner, {}, own.id);
    await drizzle().execute(sql`DELETE FROM "course_files" WHERE "course_id" = ${own.id}`);
    await drizzle().execute(sql`DELETE FROM "lessons" WHERE "course_id" = ${own.id}`);
    await drizzle().execute(sql`DELETE FROM "modules" WHERE "course_id" = ${own.id}`);
    await drizzle().execute(sql`DELETE FROM "_lessons_v" WHERE "version_course_id" = ${own.id}`);
    await drizzle().execute(sql`DELETE FROM "_modules_v" WHERE "version_course_id" = ${own.id}`);
    await expect(
      payload.delete({ collection: "courses", id: own.id, ...as("manager") }),
    ).rejects.toThrow(/ne peut pas être supprimé/);
  });
});

describe("the personal link", () => {
  const claim = (user: ActingUser, token: string, now?: Date) =>
    claimEnrollment(payload, user, token, now);

  it("opens the access once, for the account with that address; the job holds no secret", async () => {
    const { id } = await add(SEED_PUBLIC.email);
    const { docs: jobs } = await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "courseInvitation" } },
      showHiddenFields: true,
      ...system,
    });
    expect(jobs.map(({ input }) => input)).toEqual([{ enrollmentId: id }]);
    const token = await linkFor(SEED_PUBLIC.email);
    expect((await read(id)).tokenHash).not.toBe(token);
    expect(await reaches(who.learner)).toEqual(everything(false));

    expect(await claim(who.learner, token)).toMatchObject({ ok: true, courseId: course.id });
    expect(await read(id)).toMatchObject({
      status: "active",
      learner: who.learner.id,
      tokenHash: null,
    });
    expect(await reaches(who.learner)).toEqual(everything(true));
    expect(await claim(who.learner, token)).toEqual({ ok: false, reason: "invalid" });
  });

  it("does nothing for another account, or an address nobody confirmed", async () => {
    const { id } = await add(SEED_PUBLIC.email);
    const token = await linkFor(SEED_PUBLIC.email);
    expect(await claim(who.otherTrainer, token)).toEqual({ ok: false, reason: "otherAddress" });
    const verify = (_verified: boolean) =>
      payload.update({
        collection: "users",
        id: who.learner.id,
        data: { _verified },
        ...system,
      });
    await verify(false);
    expect(await claim(who.learner, token)).toEqual({ ok: false, reason: "otherAddress" });
    await verify(true);
    expect((await read(id)).status).toBe("invited");
  });

  it("a manager can tick the box that sends a new link", () => {
    // From the finished configuration: Payload greys out every virtual field that does not say otherwise.
    const box = payload.collections.enrollments.config.flattenedFields.find(
      ({ name }) => name === "resendLink",
    );
    expect(box?.admin).toMatchObject({ readOnly: false });
  });

  it("sends one new link per tick: the answer to a save clears the box", async () => {
    const { id } = await add(SEED_PUBLIC.email);
    const first = await linkFor(SEED_PUBLIC.email);
    // What the page shows after saving, and sends back with the next change.
    const { resendLink } = await change(id, { resendLink: true });
    expect(resendLink).toBe(false);
    const second = await linkFor(SEED_PUBLIC.email);
    expect(second).not.toBe(first);

    await change(id, { resendLink });
    expect(await linkFor(SEED_PUBLIC.email)).toBe(second);
    expect(await claim(who.learner, second)).toMatchObject({ ok: true });
  });

  it("stops after thirty days, at the end of the access, once withdrawn, or replaced", async () => {
    const { id } = await add(SEED_PUBLIC.email);
    const first = await linkFor(SEED_PUBLIC.email);
    const expiry = new Date((await read(id)).linkExpiresAt ?? 0);
    expect(expiry.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(await claim(who.learner, first, expiry)).toEqual({ ok: false, reason: "expired" });

    await change(id, { resendLink: true });
    const second = await linkFor(SEED_PUBLIC.email);
    expect(second).not.toBe(first);
    expect(await claim(who.learner, first)).toEqual({ ok: false, reason: "invalid" });

    const endsAt = new Date(Date.now() + DAY);
    await change(id, { endsAt: endsAt.toISOString() });
    expect(await claim(who.learner, second, endsAt)).toEqual({ ok: false, reason: "expired" });
    await change(id, { status: "withdrawn" });
    expect(await claim(who.learner, second)).toEqual({ ok: false, reason: "invalid" });
    for (const forged of ["", "abc", "0".repeat(64)]) {
      expect(await claim(who.learner, forged)).toEqual({ ok: false, reason: "invalid" });
    }
  });

  it("a corrected address kills the first link at once", async () => {
    const { id } = await add(SEED_PUBLIC.email);
    const token = await linkFor(SEED_PUBLIC.email);
    await change(id, { email: "corrigee@example.test" });
    expect(await claim(who.learner, token)).toEqual({ ok: false, reason: "invalid" });
    await expect(linkFor("corrigee@example.test")).resolves.toMatch(/^[0-9a-f]{64}$/);
  });

  it("ten clicks at once open it once", async () => {
    await add(SEED_PUBLIC.email);
    const token = await linkFor(SEED_PUBLIC.email);
    const results = await Promise.all(Array.from({ length: 10 }, () => claim(who.learner, token)));
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
  });

  it("two links for the same course at once: one access, and the other link is kept", async () => {
    await add(SEED_PUBLIC.email);
    const first = await linkFor(SEED_PUBLIC.email);
    // As a second company's order would.
    await payload.create({
      collection: "enrollments",
      data: {
        email: SEED_PUBLIC.email,
        course: course.id,
        origin: "order",
        status: "invited",
        tenant: tenantId.upwilling,
      },
      ...system,
    });
    const second = await linkFor(SEED_PUBLIC.email);
    const results = await Promise.all([claim(who.learner, first), claim(who.learner, second)]);
    expect(results.map((result) => (result.ok ? "ok" : result.reason)).sort()).toEqual([
      "alreadyFollowing",
      "ok",
    ]);
    expect((await allOf()).map(({ status }) => status).sort()).toEqual(["active", "invited"]);
    // The database itself refuses a second one.
    await expect(follow(who.learner)).rejects.toThrow();
  });

  it("an access whose end has passed makes room for a new one", async () => {
    const old = await follow(who.learner, { endsAt: new Date(Date.now() - 1000).toISOString() });
    await payload.create({
      collection: "enrollments",
      data: {
        email: SEED_PUBLIC.email,
        course: course.id,
        origin: "order",
        status: "invited",
        tenant: tenantId.upwilling,
      },
      ...system,
    });
    expect((await claim(who.learner, await linkFor(SEED_PUBLIC.email))).ok).toBe(true);
    expect((await read(old)).status).toBe("ended");
  });

  it("opening and withdrawing at the same moment never leaves an open access", async () => {
    for (let round = 0; round < 5; round += 1) {
      const { id } = await add(SEED_PUBLIC.email);
      const token = await linkFor(SEED_PUBLIC.email);
      const [, withdrawn] = await Promise.allSettled([
        claim(who.learner, token),
        change(id, { status: "withdrawn" }),
      ]);
      const { status, learner } = await read(id);
      if (withdrawn.status === "fulfilled") {
        expect(status).toBe("withdrawn");
      } else {
        // The manager is told that it changed, and nothing of the opening is lost.
        expect(String(withdrawn.reason)).toContain(ENROLLMENT_MESSAGES.changed);
        expect([status, learner]).toEqual(["active", who.learner.id]);
        await change(id, { status: "withdrawn" });
      }
    }
  });

  it("the form explains each refusal, asks to log in, and is limited", async () => {
    const form = (token: string) => {
      browser.cookies.set("uw-course-link", token);
      return claimCourseAction();
    };
    await add(SEED_PUBLIC.email);
    const token = await linkFor(SEED_PUBLIC.email);
    acting.user = null;
    expect(await form(token)).toHaveProperty("message", expect.stringMatching(/Connectez-vous/));
    acting.user = who.otherTrainer;
    expect(await form(token)).toHaveProperty("message", expect.stringMatching(/autre adresse/));
    acting.user = who.learner;
    await setSwitch(false);
    expect(await form(token)).toHaveProperty("message", expect.stringMatching(/fermés/));
    await setSwitch(true);
    await expect(form(token)).rejects.toThrow(
      `REDIRECT /compte/cours/${String(course.id)}?acces-ouvert=1`,
    );
    expect([...browser.cookies]).toEqual([]);
    for (let attempt = 4; attempt < 20; attempt += 1) {
      await form("x");
    }
    expect(await form("x")).toHaveProperty("message", expect.stringMatching(/Trop de tentatives/));
  });
});

describe("the personal link through the login", () => {
  const TOKEN = "a1".repeat(32);
  const visit = (query: string) =>
    linkRoute.GET(new Request(`http://upwilling.localhost:3000/compte/cours/lien${query}`));

  it("goes into a cookie no script reads, and out of every address", async () => {
    const response = await visit(`?token=${TOKEN}`);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/compte/cours/acces");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(browser.cookies.get("uw-course-link")).toBe(TOKEN);
    for (const name of ["uw-course-link", "uw-after-login"]) {
      expect(browser.options.get(name), name).toMatchObject({
        httpOnly: true,
        sameSite: "lax",
        path: "/compte",
      });
    }
    expect(await pathAfterLogin()).toBe("/compte/cours/acces");
  });

  it("nothing else in the address changes where it leads", async () => {
    for (const query of [
      "",
      "?token=",
      "?token=https://pirate.example",
      `?token=${TOKEN}&token=${TOKEN}`,
      `?token=${TOKEN}x&next=//pirate.example`,
    ]) {
      browser.cookies.set("uw-course-link", TOKEN);
      expect((await visit(query)).headers.get("location"), query).toBe("/compte/cours/acces");
      expect([...browser.cookies], query).toEqual([]);
    }
  });

  it("a forged cookie never leads the login elsewhere", async () => {
    for (const forged of [
      "https://pirate.example",
      "//pirate.example",
      "/\\pirate.example",
      "/compte//pirate.example",
      "/compte/../admin",
      "/compte/cours?x=1",
      "/compte/cours/acces\n",
      "/admin",
      "/comptes/x",
      "javascript:alert(1)",
      // Would lead back here for ever.
      "/compte/connexion",
    ]) {
      browser.cookies.set("uw-after-login", forged);
      expect(await pathAfterLogin(), forged).toBe("/compte");
    }
    browser.cookies.clear();
    expect(await pathAfterLogin()).toBe("/compte");
  });

  it("comes back after a login with the right account, not after a refusal for good", async () => {
    await add(SEED_PUBLIC.email);
    await visit(`?token=${await linkFor(SEED_PUBLIC.email)}`);
    browser.cookies.delete("uw-after-login"); // the first login used it
    acting.user = who.otherTrainer;
    expect(await claimCourseAction()).toHaveProperty("status", "error");
    expect(await pathAfterLogin()).toBe("/compte/cours/acces");

    await visit(`?token=${TOKEN}`);
    expect(await claimCourseAction()).toHaveProperty("status", "error");
    expect(await pathAfterLogin()).toBe("/compte");
  });

  it("an access that starts later leads to the list", async () => {
    await add(SEED_PUBLIC.email, { startsAt: new Date(Date.now() + DAY).toISOString() });
    await visit(`?token=${await linkFor(SEED_PUBLIC.email)}`);
    await expect(claimCourseAction()).rejects.toThrow("REDIRECT /compte/cours?acces-ouvert=1");
  });
});

describe("a company's order", () => {
  let reference = 0;
  /** Seats held and not paid, as the order form leaves them. */
  async function newOrder(emails: readonly string[], endsInDays = 31) {
    const startsAt = Date.now() + (endsInDays - 1) * DAY;
    const tenant = tenantId.upwilling;
    const session = await payload.create({
      collection: "public-sessions",
      data: {
        training,
        status: "open",
        startsAt: new Date(startsAt).toISOString(),
        startsAt_tz: "Europe/Paris",
        endsAt: new Date(startsAt + DAY).toISOString(),
        endsAt_tz: "Europe/Paris",
        location: "Salle de test",
        capacity: 10,
        tenant,
      },
      ...system,
    });
    const order = await payload.create({
      collection: "company-orders",
      data: {
        status: "pending_payment",
        paymentMethod: "card",
        session: session.id,
        trainingTitle: "Formation",
        seats: emails.length,
        unitPriceCents: 100,
        totalCents: 100 * emails.length,
        vatNote: "HT",
        companyName: "Société Exemple",
        participants: emails.map((email) => ({ name: "Personne", email })),
        orderReference: `session-test-${String((reference += 1))}`,
        tenant,
      },
      ...system,
    });
    for (const _ of emails) {
      await payload.create({
        collection: "seat-reservations",
        data: {
          session: session.id,
          companyOrder: order.id,
          status: "held",
          expiresAt: new Date(Date.now() + DAY).toISOString(),
          tenant,
        },
        ...system,
      });
    }
    return { id: order.id, session: session.id, reference: order.orderReference };
  }
  type TestOrder = Awaited<ReturnType<typeof newOrder>>;
  /** What the payment's job does once the money is there. */
  const pay = (order: TestOrder) =>
    inTransaction(payload, (req) =>
      applyOrderToCompanySeats([inviteParticipants])(req, {
        tenantId: tenantId.upwilling,
        order: { id: 1, reference: order.reference },
        status: "paid",
        paidAt: new Date(),
      }),
    );
  const cancelSession = (order: TestOrder, name: Who = "manager") =>
    payload.update({
      collection: "public-sessions",
      id: order.session,
      data: { status: "cancelled" },
      ...as(name),
    });
  const ofOrder = async (order: TestOrder) =>
    (await allOf({ companyOrder: { equals: order.id } })).filter(
      (enrollment) => enrollment.course === course.id,
    );

  it("invites each participant until a year after the session; the link then opens the course", async () => {
    const order = await newOrder([SEED_PUBLIC.email, "collegue@example.test"]);
    expect(await ofOrder(order)).toEqual([]);
    await pay(order);
    const enrollments = await ofOrder(order);
    expect(enrollments.map(({ email }) => email).sort()).toEqual([
      "collegue@example.test",
      SEED_PUBLIC.email,
    ]);
    const { endsAt } = await payload.findByID({
      collection: "public-sessions",
      id: order.session,
      ...system,
    });
    const until = new Date(enrollments[0]?.endsAt ?? 0);
    expect(until.getUTCFullYear()).toBe(new Date(endsAt).getUTCFullYear() + 1);
    expect(enrollments[0]).toMatchObject({ status: "invited", origin: "order", learner: null });

    await payload.jobs.run({ limit: 100 });
    const text = sent.find(
      (email) => email.to === SEED_PUBLIC.email && email.text.includes("Cours suivi"),
    )?.text;
    const token = /token=([0-9a-f]{64})/.exec(text ?? "")?.[1] ?? "";
    expect(await claimEnrollment(payload, who.learner, token)).toMatchObject({ ok: true });
    expect(await reaches(who.learner)).toEqual(everything(true));
  });

  it("the same event twice, even at once, invites once", async () => {
    const order = await newOrder([SEED_PUBLIC.email]);
    await pay(order);
    const again = () =>
      inTransaction(payload, (req) =>
        inviteParticipants(req, {
          companyOrderId: order.id,
          tenantId: tenantId.upwilling,
          sessionId: order.session,
        }),
      );
    await again();
    expect(await ofOrder(order)).toHaveLength(1);
    await payload.db.deleteMany({ collection: "enrollments", where: { id: { exists: true } } });
    await Promise.allSettled([again(), again(), again()]);
    expect(await ofOrder(order)).toHaveLength(1);
  });

  it("a cancelled session takes back what the order gave, opened or not, and nothing else", async () => {
    const order = await newOrder([SEED_PUBLIC.email, "collegue@example.test"]);
    const other = await newOrder(["ailleurs@example.test"]);
    await pay(order);
    await pay(other);
    const mine = (await ofOrder(order)).find(({ email }) => email === SEED_PUBLIC.email);
    await payload.update({
      collection: "enrollments",
      id: mine?.id ?? 0,
      data: { learner: who.learner.id, claimedAt: new Date().toISOString() },
      ...system,
    });
    expect((await reaches(who.learner)).page).toBe(true);

    // An editor may cancel a session, and may not write an access: the order still takes it back.
    await cancelSession(order, "editor");
    expect((await ofOrder(order)).map(({ status }) => status)).toEqual(["withdrawn", "withdrawn"]);
    expect((await ofOrder(other)).map(({ status }) => status)).toEqual(["invited"]);
    expect(await reaches(who.learner)).toEqual(everything(false));
    await payload.jobs.run({ limit: 100 });
    expect(sent.map(({ to }) => to)).not.toContain("collegue@example.test");
  });

  it("gives nothing without a payment, while closed, or without a published course", async () => {
    const abandoned = await newOrder(["a@example.test"]);
    await cancelSession(abandoned);
    expect(await ofOrder(abandoned)).toEqual([]);

    await setSwitch(false);
    const closed = await newOrder(["b@example.test"]);
    await pay(closed);
    const { status } = await payload.findByID({
      collection: "company-orders",
      id: closed.id,
      ...system,
    });
    expect(status).toBe("confirmed");
    expect(await allOf()).toEqual([]);
    await setSwitch(true);

    const draft = await payload.create({
      collection: "courses",
      data: { title: "En préparation", training, tenant: tenantId.upwilling },
      draft: true,
      ...system,
    });
    await pay(await newOrder(["c@example.test"]));
    expect((await allOf()).map((enrollment) => enrollment.course)).not.toContain(draft.id);
  });
});

describe("personal data", () => {
  it("closes what is over, and erases what was never opened after thirty days", async () => {
    const past = new Date(Date.now() - HOUR).toISOString();
    const invited = await follow(who.learner, {
      status: "invited",
      learner: null,
      claimedAt: null,
      endsAt: past,
    });
    const followed = await follow(who.learner, { endsAt: past });
    const orphan = await follow(who.otherTrainer, { learner: null });
    const running = await follow(who.trainer);
    expect(await closeEndedEnrollments(payload)).toBe(3);
    expect(await closeEndedEnrollments(payload)).toBe(0);
    expect((await read(running)).status).toBe("active");

    expect(await eraseUnusedEnrollments(payload)).toBe(0);
    expect(await eraseUnusedEnrollments(payload, new Date(Date.now() + 31 * DAY))).toBe(2);
    expect((await allOf()).map(({ id }) => id)).toEqual([followed, running]);
    expect([invited, orphan]).toHaveLength(2);
  });

  it("finds a person's accesses, by address or account, and keeps the ones opened", async () => {
    await follow(who.learner, { email: "ancienne@example.test" });
    await add("attente@example.test");
    const person = { userId: who.learner.id, email: "Attente@example.test" };
    expect(await exportEnrollments(payload, tenantId.upwilling, person)).toHaveLength(2);
    expect(await exportEnrollments(payload, tenantId.careerboost, person)).toEqual([]);
    expect(await anonymizeEnrollments(payload, tenantId.upwilling, person)).toEqual({
      erased: 1,
      kept: 1,
    });
  });
});
