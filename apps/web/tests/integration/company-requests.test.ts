import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_TRAININGS } from "../../scripts/seed-catalog";
import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { findTrainingChoices } from "../../src/modules/catalog/services/trainings";
import type { RequestStatus } from "../../src/modules/forms/company-requests";
import { type FormState, sendInCompanyRequestAction } from "../../src/modules/forms/server/actions";
import {
  anonymizeSubmissions,
  exportSubmissions,
} from "../../src/modules/forms/services/data-requests";
import { deleteOldSubmissions } from "../../src/modules/forms/services/retention";
import { storeSubmission } from "../../src/modules/forms/services/submissions";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";
import { buildPerson } from "../factories/person";

// In-company training requests (Task 6.3, AC-07) against a real database. What every public form shares (anti-bot,
// switch, duplicates, transaction) is covered by forms.test.ts.
const request = vi.hoisted(() => ({ host: "", ip: "" }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host, "x-real-ip": request.ip })),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ success: true })));

type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };

const PUBLISHED = "linux-embarque-bases";
const DRAFT = SEED_TRAININGS.find(({ status }) => status === "draft")?.slug ?? "";

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const users = {} as Record<
  | "manager"
  | "editor"
  | "associationManager"
  | "associationEditor"
  | "superAdmin"
  | "trainer"
  | "publicAccount",
  ActingUser
>;

const asUser = (user: ActingUser) => ({ user, overrideAccess: false as const });

async function actingUser(email: string): Promise<ActingUser> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  const user = docs[0];
  if (user === undefined) {
    throw new Error(`user ${email} is missing`);
  }
  return { ...user, collection: "users" };
}

async function newStaff(email: string, site: Site, role: "editor" | "manager") {
  await payload.create({
    collection: "users",
    data: {
      email,
      password: "synthetic-password-1",
      roles: ["staff"],
      tenants: [{ tenant: tenantId[site], role }],
      _verified: true,
    },
    overrideAccess: true,
  });
  return actingUser(email);
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  for (const { slug, id } of tenants.docs) {
    tenantId[slug] = id;
  }
  users.manager = await actingUser(SEED_STAFF.upwilling.email); // manager in the seed
  users.associationEditor = await actingUser(SEED_STAFF.careerboost.email); // editor in the seed
  users.superAdmin = await actingUser(SEED_ADMIN.email);
  users.trainer = await actingUser(SEED_TRAINER.email);
  users.publicAccount = await actingUser(SEED_PUBLIC.email);
  users.editor = await newStaff("redaction.upwilling@example.test", "upwilling", "editor");
  users.associationManager = await newStaff(
    "bureau.careerboost@example.test",
    "careerboost",
    "manager",
  );
}, 120_000);

let visitor = 0;
beforeEach(async () => {
  await payload.delete({ collection: "form-submissions", where: {}, overrideAccess: true });
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  visitor += 1;
  request.ip = `192.0.2.${visitor}`;
  request.host = "upwilling.localhost:3000";
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await payload.destroy();
});

const person = buildPerson();
const TYPED = {
  name: `${person.firstName} ${person.lastName}`,
  email: person.email,
  phone: "01 02 03 04 05",
  company: "Société Exemple",
  participants: "8",
  training: PUBLISHED,
  message: "Bonjour, une demande synthétique pour notre équipe.",
};

function send(changes: Record<string, string> = {}): Promise<FormState> {
  const data = new FormData();
  data.set("cf-turnstile-response", "synthetic-token");
  for (const [name, value] of Object.entries({ ...TYPED, ...changes })) {
    data.set(name, value);
  }
  return sendInCompanyRequestAction({ status: "idle" }, data);
}

const stored = async () =>
  (
    await payload.find({
      collection: "form-submissions",
      sort: "id",
      depth: 0,
      overrideAccess: true,
    })
  ).docs;

async function trainingId(slug: string): Promise<number> {
  const { docs } = await payload.find({
    collection: "trainings",
    where: { slug: { equals: slug } },
    depth: 0,
    overrideAccess: true,
  });
  return docs[0]?.id ?? 0;
}

async function receivedId(): Promise<number> {
  expect(await send()).toEqual({ status: "sent" });
  return (await stored()).at(-1)?.id ?? 0;
}

const move = (id: number, requestStatus: RequestStatus, user = users.manager) =>
  payload.update({
    collection: "form-submissions",
    id,
    data: { requestStatus },
    depth: 0,
    ...asUser(user),
  });

describe("sending a request", () => {
  it("keeps it as new, with the training, whatever else the form claims", async () => {
    expect(
      await send({ requestStatus: "accepted", status: "done", tenant: "2", kind: "contact" }),
    ).toEqual({ status: "sent" });
    expect(await stored()).toMatchObject([
      {
        ...TYPED,
        participants: 8,
        training: await trainingId(PUBLISHED),
        kind: "inCompanyRequest",
        requestStatus: "new",
        status: "new",
        tenant: tenantId.upwilling,
      },
    ]);
  });

  it("accepts a request without a training", async () => {
    expect(await send({ training: "" })).toEqual({ status: "sent" });
    expect((await stored())[0]?.training).toBeNull();
  });

  it("refuses a training that visitors cannot see, and gives back what was typed", async () => {
    expect(DRAFT).not.toBe("");
    for (const training of [DRAFT, "inconnue", "../x"]) {
      expect(await send({ training })).toMatchObject({
        status: "error",
        errors: { training: expect.stringContaining("n’est plus proposée") as string },
        values: { ...TYPED, training },
      });
    }
    expect(await stored()).toEqual([]);
  });

  it("does not exist on the association's site", async () => {
    request.host = "careerboost.localhost:3000";
    for (const training of ["", PUBLISHED]) {
      await expect(send({ training })).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    }
    expect(await stored()).toEqual([]);
  });

  it("is limited to 10 an hour per visitor", async () => {
    for (let n = 1; n <= 10; n += 1) {
      expect(await send({ participants: String(n) })).toEqual({ status: "sent" });
    }
    expect(await send({ participants: "11" })).toMatchObject({
      message: "Trop de tentatives. Réessayez dans quelques minutes.",
    });
  });

  it("notifies the academy with a number and nothing about the company", async () => {
    const id = await receivedId();
    const { docs } = await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "sendEmail" } },
      depth: 0,
      overrideAccess: true,
    });
    expect(docs.map((job) => job.input)).toEqual([
      {
        to: "contact.upwilling@example.test",
        template: "inCompanyRequestReceived",
        site: "upwilling",
        reference: String(id),
        url: null,
      },
    ]);
  });

  it("offers the published trainings only", async () => {
    const slugs = (await findTrainingChoices("upwilling")).map(({ slug }) => slug);
    const published = SEED_TRAININGS.filter(({ status }) => status === "published");
    expect([...slugs].sort()).toEqual(published.map(({ slug }) => slug).sort());
  });
});

describe("following a request", () => {
  it("goes through the steps, and the shared follow-up with it", async () => {
    const id = await receivedId();
    expect(await move(id, "quoteSent")).toMatchObject({ status: "inProgress" });
    expect(await move(id, "accepted")).toMatchObject({
      requestStatus: "accepted",
      status: "done",
    });
  });

  it("refuses a step that skips another, and changes nothing", async () => {
    const id = await receivedId();
    await expect(move(id, "accepted")).rejects.toMatchObject({
      status: 400,
      data: {
        errors: [
          {
            path: "requestStatus",
            message: "Depuis « Nouvelle », étapes possibles : « Devis envoyé », « Refusée ».",
          },
        ],
      },
    });
    expect((await stored())[0]).toMatchObject({ requestStatus: "new", status: "new" });
  });

  it("cannot be bypassed by the shared follow-up or by emptying the step", async () => {
    const id = await receivedId();
    const updated = await payload.update({
      collection: "form-submissions",
      id,
      data: { status: "done", requestStatus: null },
      depth: 0,
      ...asUser(users.manager),
    });
    expect(updated).toMatchObject({ requestStatus: "new", status: "new" });
  });

  it("does not give steps to other messages", async () => {
    const result = await storeSubmission(payload, "upwilling", {
      kind: "contact",
      name: TYPED.name,
      email: TYPED.email,
      subject: "Objet synthétique",
      message: TYPED.message,
    });
    const id = result.outcome === "stored" ? result.id : 0;
    expect((await move(id, "accepted")).requestStatus).toBeNull();
  });
});

describe("who sees the requests", () => {
  const list = (user: ActingUser) =>
    payload.find({ collection: "form-submissions", depth: 0, ...asUser(user) });

  it("the academy's managers and super admins read and move them", async () => {
    const id = await receivedId();
    for (const user of [users.manager, users.superAdmin]) {
      expect((await list(user)).docs.map((doc) => doc.id)).toEqual([id]);
    }
    await move(id, "quoteSent", users.superAdmin);
    await move(id, "refused", users.manager);
  });

  it("the academy's editors keep the other messages but not the requests", async () => {
    const id = await receivedId();
    const contact = await storeSubmission(payload, "upwilling", {
      kind: "contact",
      name: TYPED.name,
      email: TYPED.email,
      subject: "Objet synthétique",
      message: TYPED.message,
    });
    const { docs, totalDocs } = await list(users.editor);
    expect([docs.map((doc) => doc.id), totalDocs]).toEqual([
      [contact.outcome === "stored" ? contact.id : 0],
      1,
    ]);
    await expectNothing(id, users.editor);
  });

  it("the association's staff, trainers and public accounts get nothing", async () => {
    const id = await receivedId();
    for (const user of [users.associationManager, users.associationEditor]) {
      expect((await list(user)).docs).toEqual([]);
      await expectNothing(id, user);
    }
    for (const user of [users.trainer, users.publicAccount]) {
      await expect(list(user)).rejects.toMatchObject({ status: 403 });
      await expectNothing(id, user);
    }
  });

  async function expectNothing(id: number, user: ActingUser): Promise<void> {
    const one = { collection: "form-submissions", id, ...asUser(user) } as const;
    await expect(payload.findByID(one)).rejects.toThrow();
    await expect(move(id, "quoteSent", user)).rejects.toThrow();
    await expect(payload.delete(one)).rejects.toThrow();
    expect((await stored()).find((doc) => doc.id === id)?.requestStatus).toBe("new");
  }

  it("nobody rewrites what the company sent", async () => {
    const id = await receivedId();
    const updated = await payload.update({
      collection: "form-submissions",
      id,
      data: { company: "Autre", participants: 1, training: null, phone: null },
      depth: 0,
      ...asUser(users.manager),
    });
    expect(updated).toMatchObject({
      company: TYPED.company,
      participants: 8,
      training: await trainingId(PUBLISHED),
      phone: TYPED.phone,
    });
  });
});

describe("personal data", () => {
  const subject = { tenant: "upwilling", email: TYPED.email } as const;

  it("is exported with the training's title and the step", async () => {
    await receivedId();
    expect(await exportSubmissions(payload, subject)).toMatchObject([
      {
        ...TYPED,
        participants: 8,
        training: SEED_TRAININGS.find(({ slug }) => slug === PUBLISHED)?.title,
        requestStatus: "new",
      },
    ]);
  });

  it("is erased on request, company included; the request can still be followed", async () => {
    const id = await receivedId();
    expect(await anonymizeSubmissions(payload, subject)).toBe(1);
    expect((await stored())[0]).toMatchObject({
      name: null,
      email: null,
      phone: null,
      company: null,
      message: null,
      participants: 8,
      requestStatus: "new",
    });
    await move(id, "refused");
  });

  it("is deleted 12 months after reception, whatever the step", async () => {
    const id = await receivedId();
    await move(id, "quoteSent");
    const later = new Date();
    later.setUTCMonth(later.getUTCMonth() + 13);
    expect(await deleteOldSubmissions(payload, later)).toBe(1);
    expect(await stored()).toEqual([]);
  });
});

describe("appointment link (AC-17)", () => {
  const save = (appointmentUrl: string) =>
    payload.update({
      collection: "site-settings",
      where: { tenant: { equals: tenantId.upwilling } },
      data: { appointmentUrl },
      depth: 0,
      ...asUser(users.manager),
    });

  it("is an https address, set by the academy's managers", async () => {
    expect((await save("https://example.com/agenda")).docs[0]?.appointmentUrl).toBe(
      "https://example.com/agenda",
    );
    const refused = await save("javascript:alert(1)");
    expect(refused.docs).toEqual([]);
    expect(refused.errors).toHaveLength(1);
  });
});
