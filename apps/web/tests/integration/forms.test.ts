import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import {
  type FormState,
  sendContactAction,
  sendVolunteerAction,
} from "../../src/modules/forms/server/actions";
import {
  anonymizeSubmissions,
  exportSubmissions,
} from "../../src/modules/forms/services/data-requests";
import { deleteOldSubmissions } from "../../src/modules/forms/services/retention";
import { storeSubmission } from "../../src/modules/forms/services/submissions";
import type { ContactSubmission } from "../../src/modules/forms/validation";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";
import { buildPerson } from "../factories/person";

// Public forms (Task 5.4, CB-07) against a real database. The server actions run as in the app, with the request
// headers and Cloudflare's answer replaced; what a visitor sees in the browser is covered by the e2e test.
const request = vi.hoisted(() => ({ host: "", ip: "" }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host, "x-real-ip": request.ip })),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
const siteverify = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", siteverify);

type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };
const SITES: readonly Site[] = ["upwilling", "careerboost"];
const other = (site: Site): Site => (site === "upwilling" ? "careerboost" : "upwilling");

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
const staff = {} as Record<Site, ActingUser>;
/** A manager of both sites: the one person who could try to move a message between them. */
let bothSites: ActingUser;
let superAdmin: ActingUser;
let trainer: ActingUser;
let publicAccount: ActingUser;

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
    throw new Error(`seed user ${email} is missing`);
  }
  return { ...user, collection: "users" };
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const settings = await payload.find({
    collection: "site-settings",
    depth: 1,
    overrideAccess: true,
  });
  for (const doc of settings.docs) {
    if (typeof doc.tenant === "object" && doc.tenant !== null) {
      tenantId[doc.tenant.slug] = doc.tenant.id;
      settingsId[doc.tenant.slug] = doc.id;
    }
  }
  for (const site of SITES) {
    staff[site] = await actingUser(SEED_STAFF[site].email);
  }
  superAdmin = await actingUser(SEED_ADMIN.email);
  trainer = await actingUser(SEED_TRAINER.email);
  publicAccount = await actingUser(SEED_PUBLIC.email);
  await payload.create({
    collection: "users",
    data: {
      email: "deux.sites@example.test",
      password: "synthetic-password-1",
      roles: ["staff"],
      tenants: SITES.map((site) => ({ tenant: tenantId[site], role: "manager" as const })),
      _verified: true,
    },
    overrideAccess: true,
  });
  bothSites = await actingUser("deux.sites@example.test");
}, 120_000);

let visitor = 0;
beforeEach(async () => {
  await payload.delete({ collection: "form-submissions", where: {}, overrideAccess: true });
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  // A new visitor for each test, so rate limits do not add up.
  visitor += 1;
  request.ip = `192.0.2.${visitor}`;
  request.host = "careerboost.localhost:3000";
  siteverify.mockReset();
  siteverify.mockImplementation(() => Promise.resolve(Response.json({ success: true })));
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await payload.destroy();
});

type Fields = Record<string, string | string[]>;

function contactFields(changes: Fields = {}): Fields {
  const person = buildPerson();
  return {
    name: `${person.firstName} ${person.lastName}`,
    email: person.email,
    subject: "Objet synthétique",
    message: "Bonjour, ceci est un message synthétique.",
    ...changes,
  };
}

function volunteerFields(changes: Fields = {}): Fields {
  const { subject: _subject, ...common } = contactFields();
  return {
    ...common,
    phone: "01 02 03 04 05",
    interests: ["events", "admin"],
    availability: "monthly",
    ...changes,
  };
}

function formData(fields: Fields): FormData {
  const data = new FormData();
  data.set("cf-turnstile-response", "synthetic-token");
  for (const [name, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      data.append(name, item);
    }
  }
  return data;
}

const IDLE: FormState = { status: "idle" };
const sendContact = (fields: Fields) => sendContactAction(IDLE, formData(fields));
const sendVolunteer = (fields: Fields) => sendVolunteerAction(IDLE, formData(fields));

const stored = async () =>
  (
    await payload.find({
      collection: "form-submissions",
      sort: "id",
      depth: 0,
      overrideAccess: true,
    })
  ).docs;
const emailJobs = async () =>
  (
    await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "sendEmail" } },
      depth: 0,
      overrideAccess: true,
    })
  ).docs;

const submission = (changes: Partial<ContactSubmission> = {}): ContactSubmission => ({
  kind: "contact",
  name: "Prénom Exemple",
  email: "personne@example.test",
  subject: "Objet synthétique",
  message: "Bonjour, ceci est un message synthétique.",
  ...changes,
});

async function storedId(site: Site, changes?: Partial<ContactSubmission>): Promise<number> {
  const result = await storeSubmission(payload, site, submission(changes));
  if (result.outcome !== "stored") {
    throw new Error("expected a new message");
  }
  return result.id;
}

describe("sending a form", () => {
  it("keeps a contact message on the site of the request, whatever the form claims", async () => {
    for (const site of SITES) {
      request.host = `${site}.localhost:3000`;
      const fields = contactFields();
      expect(
        await sendContact({
          ...fields,
          tenant: String(tenantId[other(site)]),
          status: "done",
          kind: "volunteer",
        }),
      ).toEqual({ status: "sent" });
      expect((await stored()).at(-1)).toMatchObject({
        ...fields,
        kind: "contact",
        status: "new",
        tenant: tenantId[site],
      });
    }
  });

  it("keeps a volunteer application on Career Boost, and does not exist on the academy", async () => {
    const fields = volunteerFields();
    expect(await sendVolunteer(fields)).toEqual({ status: "sent" });
    expect(await stored()).toMatchObject([
      { ...fields, kind: "volunteer", status: "new", tenant: tenantId.careerboost },
    ]);

    request.host = "upwilling.localhost:3000";
    await expect(sendVolunteer(volunteerFields())).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(await stored()).toHaveLength(1);
  });

  it("refuses an invalid form with its errors and what was typed, and keeps nothing", async () => {
    const fields = contactFields({ email: "pas-une-adresse", message: "Court" });
    expect(await sendContact(fields)).toMatchObject({
      status: "error",
      errors: {
        email: expect.stringContaining("adresse e-mail valide") as string,
        message: expect.stringContaining("au moins 10") as string,
      },
      values: fields,
    });
    expect(await stored()).toEqual([]);
    expect(await emailJobs()).toEqual([]);
    // Refused before asking Cloudflare.
    expect(siteverify).not.toHaveBeenCalled();
  });

  it("refuses when the anti-bot check fails or does not answer", async () => {
    siteverify.mockImplementation(() =>
      Promise.resolve(Response.json({ success: false, "error-codes": ["invalid-input-response"] })),
    );
    expect(await sendContact(contactFields())).toMatchObject({
      status: "error",
      message: "Vérification anti-robot échouée. Réessayez.",
    });
    siteverify.mockRejectedValue(new Error("network down (synthetic)"));
    expect(await sendContact(contactFields())).toMatchObject({
      status: "error",
      message: expect.stringContaining("ne répond pas") as string,
    });
    expect(await stored()).toEqual([]);
  });

  it("limits valid messages to 10 an hour per visitor; correcting a form does not count", async () => {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await sendContact(contactFields({ email: "" }));
    }
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(await sendContact(contactFields())).toEqual({ status: "sent" });
    }
    expect(await sendContact(contactFields())).toMatchObject({
      status: "error",
      message: "Trop de tentatives. Réessayez dans quelques minutes.",
    });
    expect(await stored()).toHaveLength(10);
    // The other form and other visitors are counted apart.
    expect(await sendVolunteer(volunteerFields())).toEqual({ status: "sent" });
    request.ip = "198.51.100.1";
    expect(await sendContact(contactFields())).toEqual({ status: "sent" });
  });

  it("is refused at once while the site's switch is off, on that site only", async () => {
    const setSwitch = (forms: boolean) =>
      payload.update({
        collection: "site-settings",
        id: settingsId.careerboost,
        data: { features: { forms } },
        overrideAccess: true,
      });
    await setSwitch(false);
    try {
      for (const state of [
        await sendContact(contactFields()),
        await sendVolunteer(volunteerFields()),
      ]) {
        expect(state).toMatchObject({
          status: "error",
          message: "Ce formulaire est momentanément fermé. Merci de réessayer plus tard.",
        });
      }
      request.host = "upwilling.localhost:3000";
      expect(await sendContact(contactFields())).toEqual({ status: "sent" });
    } finally {
      await setSwitch(true);
    }
    expect(await stored()).toMatchObject([{ tenant: tenantId.upwilling }]);
  });
});

describe("duplicates", () => {
  it("answers the same but keeps and notifies once", async () => {
    const fields = contactFields();
    expect(await sendContact(fields)).toEqual({ status: "sent" });
    expect(await sendContact(fields)).toEqual({ status: "sent" });
    expect(await stored()).toHaveLength(1);
    expect(await emailJobs()).toHaveLength(1);
    // A different message from the same person is a new one.
    await sendContact({ ...fields, message: "Bonjour, une autre question synthétique." });
    expect(await stored()).toHaveLength(2);
  });

  it("holds when the same message arrives several times at once", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => storeSubmission(payload, "careerboost", submission())),
    );
    expect(results.map((result) => result.outcome).sort()).toEqual([
      "duplicate",
      "duplicate",
      "duplicate",
      "duplicate",
      "stored",
    ]);
    expect(await stored()).toHaveLength(1);
    expect(await emailJobs()).toHaveLength(1);
  });

  it("spans midnight, ends after a day, and never mixes the sites", async () => {
    const id = await storedId("careerboost");
    expect((await storeSubmission(payload, "upwilling", submission())).outcome).toBe("stored");

    const received = new Date((await stored()).find((doc) => doc.id === id)?.createdAt ?? "");
    const hoursLater = (hours: number) => new Date(received.getTime() + hours * 60 * 60 * 1000);
    expect(
      (await storeSubmission(payload, "careerboost", submission(), hoursLater(23.9))).outcome,
    ).toBe("duplicate");
    expect(
      (await storeSubmission(payload, "careerboost", submission(), hoursLater(24.1))).outcome,
    ).toBe("stored");
  });
});

describe("internal notification", () => {
  it("goes to the site's contact address and says nothing about the visitor", async () => {
    const fields = volunteerFields();
    await sendVolunteer(fields);
    const id = (await stored())[0]?.id;
    const [job] = await emailJobs();
    expect(job?.input).toEqual({
      to: "contact.careerboost@example.test",
      template: "volunteerReceived",
      site: "careerboost",
      reference: String(id),
      url: null,
    });

    const send = vi.spyOn(payload, "sendEmail").mockResolvedValue(undefined);
    await payload.jobs.run({ limit: 5 });
    expect(send).toHaveBeenCalledTimes(1);
    const email = JSON.stringify(send.mock.calls[0]?.[0]);
    send.mockRestore();
    expect(email).toContain(`Nouvelle candidature bénévole n° ${id} — Career Boost`);
    for (const value of [fields.name, fields.email, fields.phone, fields.message]) {
      expect(email).not.toContain(value);
    }
  });

  it("is saved with the message or not at all", async () => {
    const queue = vi
      .spyOn(payload.jobs, "queue")
      .mockRejectedValue(new Error("queue refused (synthetic)"));
    const state = await sendContact(contactFields());
    queue.mockRestore();
    expect(state).toMatchObject({
      status: "error",
      message: expect.stringContaining("erreur inattendue") as string,
    });
    expect(await stored()).toEqual([]);
  });

  it("does not lose the message when the site has no contact address", async () => {
    const setContact = (contactEmail: string | null) =>
      payload.update({
        collection: "site-settings",
        id: settingsId.careerboost,
        data: { contactEmail },
        overrideAccess: true,
      });
    await setContact(null);
    try {
      expect(await sendContact(contactFields())).toEqual({ status: "sent" });
    } finally {
      await setContact("contact.careerboost@example.test");
    }
    expect(await stored()).toHaveLength(1);
    expect(await emailJobs()).toEqual([]);
  });
});

describe("who sees the messages", () => {
  const id = {} as Record<Site, number>;
  beforeEach(async () => {
    for (const site of SITES) {
      id[site] = await storedId(site);
    }
  });

  it.each(SITES)("staff of %s read and follow up their own site's messages only", async (site) => {
    const acting = asUser(staff[site]);
    const visible = await payload.find({ collection: "form-submissions", depth: 0, ...acting });
    expect(visible.docs.map((doc) => doc.id)).toEqual([id[site]]);
    const updated = await payload.update({
      collection: "form-submissions",
      id: id[site],
      data: { status: "inProgress" },
      depth: 0,
      ...acting,
    });
    expect(updated.status).toBe("inProgress");

    const foreign = { collection: "form-submissions", id: id[other(site)], ...acting } as const;
    await expect(payload.findByID(foreign)).rejects.toThrow();
    await expect(payload.update({ ...foreign, data: { status: "done" } })).rejects.toThrow();
    await expect(payload.delete(foreign)).rejects.toThrow();
  });

  it("staff cannot rewrite a message, move it to the other site or see its duplicate key", async () => {
    const updated = await payload.update({
      collection: "form-submissions",
      id: id.upwilling,
      data: {
        name: "Autre",
        email: "autre@example.test",
        message: "Réécrit",
        kind: "volunteer",
        tenant: tenantId.careerboost,
      },
      depth: 0,
      ...asUser(bothSites),
    });
    expect(updated).toMatchObject({ ...submission(), tenant: tenantId.upwilling });
    expect(updated).not.toHaveProperty("dedupeKey");
    await expect(
      payload.find({
        collection: "form-submissions",
        where: { dedupeKey: { like: "a" } },
        ...asUser(bothSites),
      }),
    ).rejects.toThrow();
  });

  it("managers delete their site's messages, editors do not", async () => {
    await expect(
      payload.delete({
        collection: "form-submissions",
        id: id.careerboost,
        ...asUser(staff.careerboost), // editor in the seed
      }),
    ).rejects.toMatchObject({ status: 403 });
    await payload.delete({
      collection: "form-submissions",
      id: id.upwilling,
      ...asUser(staff.upwilling), // manager in the seed
    });
    expect((await stored()).map((doc) => doc.id)).toEqual([id.careerboost]);
  });

  it("visitors, public accounts and trainers can do nothing with them", async () => {
    for (const user of [undefined, publicAccount, trainer]) {
      const acting = { overrideAccess: false, ...(user === undefined ? {} : { user }) } as const;
      const one = { collection: "form-submissions", id: id.careerboost, ...acting } as const;
      await expect(payload.find({ collection: "form-submissions", ...acting })).rejects.toThrow();
      await expect(payload.count({ collection: "form-submissions", ...acting })).rejects.toThrow();
      await expect(payload.findByID(one)).rejects.toThrow();
      await expect(payload.update({ ...one, data: { status: "done" } })).rejects.toThrow();
      await expect(payload.delete(one)).rejects.toThrow();
    }
  });

  it("nobody creates one through the API, not even a super admin", async () => {
    for (const user of [undefined, publicAccount, trainer, staff.careerboost, superAdmin]) {
      await expect(
        payload.create({
          collection: "form-submissions",
          data: { ...submission(), status: "new", tenant: tenantId.careerboost },
          overrideAccess: false,
          ...(user === undefined ? {} : { user }),
        }),
      ).rejects.toMatchObject({ status: 403 });
    }
    expect(await stored()).toHaveLength(2);
  });

  it("only staff find them in the admin menu", () => {
    const { hidden } = payload.collections["form-submissions"].config.admin;
    const isHidden = hidden as (args: { user: unknown }) => boolean;
    expect([staff.careerboost, superAdmin].map((user) => isHidden({ user }))).toEqual([
      false,
      false,
    ]);
    expect([trainer, publicAccount].map((user) => isHidden({ user }))).toEqual([true, true]);
  });
});

describe("retention and data requests", () => {
  it("deletes messages past 12 months on every site, with their interests, and keeps the rest", async () => {
    const old = [await storedId("upwilling"), await storedId("careerboost")];
    await sendVolunteer(volunteerFields());
    const recent = (await stored()).at(-1)?.id ?? 0;
    const db = (payload.db as unknown as { drizzle: { execute: (q: unknown) => Promise<unknown> } })
      .drizzle;
    const now = new Date();
    const age = (id: number, days: number) =>
      db.execute(
        sql`UPDATE "form_submissions" SET "created_at" = now() - make_interval(days => ${days}) WHERE "id" = ${id}`,
      );
    for (const id of old) {
      await age(id, 370);
    }
    await age(recent, 360);

    expect(await deleteOldSubmissions(payload, now)).toBe(2);
    expect((await stored()).map((doc) => doc.id)).toEqual([recent]);
    expect(await deleteOldSubmissions(payload, now)).toBe(0);
  });

  it("exports one person's messages of one site, without technical data", async () => {
    await storedId("careerboost");
    await storedId("careerboost", { email: "autre@example.test" });
    await storedId("upwilling");
    const exported = await exportSubmissions(payload, {
      tenant: "careerboost",
      email: " Personne@example.test",
    });
    expect(exported).toHaveLength(1);
    expect(exported[0]).toMatchObject({ ...submission(), status: "new" });
    expect(exported[0]).not.toHaveProperty("dedupeKey");
  });

  it("anonymises one person's messages of one site and leaves the others", async () => {
    const id = await storedId("careerboost");
    const others = [
      await storedId("careerboost", { email: "autre@example.test" }),
      await storedId("upwilling"),
    ];
    const request_ = { tenant: "careerboost", email: "personne@example.test" } as const;
    expect(await anonymizeSubmissions(payload, request_)).toBe(1);

    const docs = await payload.find({
      collection: "form-submissions",
      depth: 0,
      overrideAccess: true,
      showHiddenFields: true,
    });
    const doc = docs.docs.find((item) => item.id === id);
    expect(doc).toMatchObject({
      kind: "contact",
      name: null,
      email: null,
      subject: null,
      message: null,
      dedupeKey: null,
    });
    expect(doc?.anonymizedAt).toBeTruthy();
    for (const otherId of others) {
      expect(docs.docs.find((item) => item.id === otherId)?.name).toBe("Prénom Exemple");
    }
    expect(await exportSubmissions(payload, request_)).toEqual([]);
    // Staff can still file an anonymised message.
    await payload.update({
      collection: "form-submissions",
      id,
      data: { status: "done" },
      ...asUser(staff.careerboost),
    });
  });
});
