import { access, readdir } from "node:fs/promises";
import path from "node:path";

import { REST_GET, REST_PATCH } from "@payloadcms/next/routes";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  SEED_ADMIN,
  SEED_PUBLIC,
  SEED_STAFF,
  SEED_STAFF_PASSWORD,
  SEED_TRAINER,
  seed,
} from "../../scripts/seed-data";
import { pdfFile, SEED_DOCUMENTS, syntheticPdf } from "../../scripts/seed-documents";
import { getEnv } from "../../src/lib/env";
import { MAX_DOCUMENT_BYTES } from "../../src/modules/documents/definitions";
import { serveDocument } from "../../src/modules/documents/server/serve-document";
import { listPublicDocuments } from "../../src/modules/documents/services/documents";
import config from "../../src/payload.config";
import type { Document, User } from "../../src/payload-types";

// Official documents (Task 5.7, CB-08, ADR-029) against a real database and real files, through Payload's own REST
// handlers where an address is involved. The page and the host rules are covered by tests/e2e/documents.spec.ts.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const MANAGER = { email: "responsable.careerboost@example.test", name: "Responsable (test)" };
/** Manages the academy and only edits the association: the level counts on the association. */
const MIXED = { email: "mixte@example.test", name: "Deux sites (test)" };

type ActingUser = User & { collection: "users" };
type Who = "visitor" | "public" | "trainer" | "academy" | "editor" | "mixed" | "manager" | "admin";
const OUTSIDERS = ["visitor", "public", "trainer", "academy", "editor", "mixed"] as const;
const MANAGERS = ["manager", "admin"] as const;

let payload: Payload;
let association: number;
let academy: number;
const users = {} as Record<Exclude<Who, "visitor">, ActingUser>;
const tokens = {} as Record<Who, string | null>;

const as = (who: Who) =>
  who === "visitor"
    ? { overrideAccess: false as const }
    : { user: users[who], overrideAccess: false as const };

const documentsDir = () => getEnv().DOCUMENTS_DIR ?? "";

function rest(who: Who, segments: string[], search = ""): Promise<Response> {
  const token = tokens[who];
  const url = `http://admin.localhost:3000/api/${segments.map(encodeURIComponent).join("/")}${search}`;
  return REST_GET(config)(
    new Request(url, { headers: token === null ? {} : { Authorization: `JWT ${token}` } }),
    { params: Promise.resolve({ slug: segments }) },
  );
}

let count = 0;
function create(isPublic: boolean, who?: Who, tenant = association): Promise<Document> {
  count += 1;
  return payload.create({
    collection: "documents",
    data: {
      title: `Document synthétique ${count}`,
      category: "other",
      documentDate: "2025-03-01T12:00:00.000Z",
      isPublic,
      tenant,
    },
    file: pdfFile(`synthetique-${count}.pdf`),
    ...(who === undefined ? { overrideAccess: true } : as(who)),
  });
}

const stored = (doc: Document) => path.join(documentsDir(), doc.filename ?? "");

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  const idOf = (slug: string) => tenants.docs.find((tenant) => tenant.slug === slug)?.id ?? 0;
  association = idOf("careerboost");
  academy = idOf("upwilling");
  for (const [account, rows] of [
    [MANAGER, [{ tenant: association, role: "manager" as const }]],
    [
      MIXED,
      [
        { tenant: academy, role: "manager" as const },
        { tenant: association, role: "editor" as const },
      ],
    ],
  ] as const) {
    await payload.create({
      collection: "users",
      data: {
        ...account,
        password: SEED_STAFF_PASSWORD,
        roles: ["staff"],
        tenants: [...rows],
        _verified: true,
      },
      overrideAccess: true,
    });
  }
  tokens.visitor = null;
  for (const [who, { email }] of Object.entries({
    public: SEED_PUBLIC,
    trainer: SEED_TRAINER,
    academy: SEED_STAFF.upwilling,
    editor: SEED_STAFF.careerboost,
    mixed: MIXED,
    manager: MANAGER,
    admin: SEED_ADMIN,
  }) as [Exclude<Who, "visitor">, { email: string }][]) {
    const { user, token } = await payload.login({
      collection: "users",
      data: { email, password: SEED_STAFF_PASSWORD },
    });
    users[who] = { ...(user as User), collection: "users" };
    tokens[who] = token ?? null;
  }
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

describe("a private document", () => {
  let secret: Document;
  beforeAll(async () => {
    secret = await create(false);
  });

  it.each(OUTSIDERS)("does not exist for: %s", async (who) => {
    const file = await rest(who, ["documents", "file", secret.filename ?? ""]);
    expect(file.status).toBe(403);
    expect(await file.text()).not.toContain("%PDF");
    expect((await rest(who, ["documents", String(secret.id)])).status).not.toBe(200);
    for (const search of ["", `?where[filename][equals]=${secret.filename}`, "?limit=0&depth=2"]) {
      const list = await rest(who, ["documents"], search);
      expect(await list.text()).not.toContain(secret.title);
    }
    const counted = await rest(who, ["documents", "count"], `?where[id][equals]=${secret.id}`);
    expect(await counted.text()).not.toContain('"totalDocs":1');
  });

  it.each(MANAGERS)(
    "is read and downloaded from the admin by: %s, without a cache",
    async (who) => {
      expect((await rest(who, ["documents", String(secret.id)])).status).toBe(200);
      const file = await rest(who, ["documents", "file", secret.filename ?? ""]);
      expect(file.status).toBe(200);
      expect(file.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await file.text()).toContain("%PDF-");
    },
  );

  it("is not on the site: no file, no line in the list", async () => {
    expect((await serveDocument(String(secret.id), "GET")).status).toBe(404);
    expect((await serveDocument(String(secret.id), "HEAD")).status).toBe(404);
    expect((await listPublicDocuments()).map(({ id }) => id)).not.toContain(secret.id);
  });

  it("cannot be reached through the public media files", async () => {
    const name = secret.filename ?? "";
    for (const guess of [name, `../${path.basename(documentsDir())}/${name}`, stored(secret)]) {
      const response = await rest("visitor", ["media", "file", guess]);
      expect(response.status).not.toBe(200);
      expect(await response.text()).not.toContain("%PDF");
    }
  });

  it("is what a new document is, unless the box is ticked", async () => {
    const doc = await payload.create({
      collection: "documents",
      data: {
        title: "Sans choix",
        category: "other",
        documentDate: "2025-03-01T12:00:00.000Z",
        tenant: association,
      } as unknown as Document,
      file: pdfFile("sans-choix.pdf"),
      overrideAccess: true,
    });
    expect(doc.isPublic).toBe(false);
  });
});

describe("a public document", () => {
  it("is listed, and downloaded by a visitor without leaving a copy in any cache", async () => {
    const doc = await create(true);
    expect(await listPublicDocuments()).toContainEqual({
      id: doc.id,
      title: doc.title,
      category: "other",
      documentDate: doc.documentDate,
      bytes: syntheticPdf("Document de demonstration").length,
    });
    const response = await serveDocument(String(doc.id), "GET");
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "application/pdf",
      "content-length": String(doc.filesize),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, noarchive",
    });
    expect(Buffer.from(await response.arrayBuffer())).toEqual(
      syntheticPdf("Document de demonstration"),
    );
    const head = await serveDocument(String(doc.id), "HEAD");
    expect([head.status, head.body]).toEqual([200, null]);
  });

  it("leaves every address at once when it becomes private", async () => {
    const doc = await create(true);
    const direct = ["documents", "file", doc.filename ?? ""];
    expect((await rest("visitor", direct)).status).toBe(200);
    await payload.update({
      collection: "documents",
      id: doc.id,
      data: { isPublic: false },
      ...as("manager"),
    });
    expect((await serveDocument(String(doc.id), "GET")).status).toBe(404);
    expect((await listPublicDocuments()).map(({ id }) => id)).not.toContain(doc.id);
    for (const who of OUTSIDERS) {
      expect((await rest(who, direct)).status).toBe(403);
    }
  });

  it("does not keep its old file once replaced", async () => {
    const doc = await create(true);
    const replacement = syntheticPdf("Version corrigee");
    const updated = await payload.update({
      collection: "documents",
      id: doc.id,
      data: {},
      file: pdfFile("version-corrigee.pdf", replacement),
      ...as("manager"),
    });
    expect(updated.filename).not.toBe(doc.filename);
    await expect(access(stored(doc))).rejects.toThrow();
    expect((await rest("visitor", ["documents", "file", doc.filename ?? ""])).status).toBe(403);
    const served = await serveDocument(String(doc.id), "GET");
    expect(Buffer.from(await served.arrayBuffer())).toEqual(replacement);
  });

  it("disappears with its file when deleted", async () => {
    const doc = await create(true);
    await payload.delete({ collection: "documents", id: doc.id, ...as("manager") });
    await expect(access(stored(doc))).rejects.toThrow();
    expect((await serveDocument(String(doc.id), "GET")).status).toBe(404);
  });

  it("answers 404 when its file is missing", async () => {
    const doc = await create(true);
    await (await import("node:fs/promises")).unlink(stored(doc));
    expect((await serveDocument(String(doc.id), "GET")).status).toBe(404);
  });

  it("cannot be pointed at another document's file", async () => {
    const [doc, secret] = [await create(true), await create(false)];
    const body = JSON.stringify({ filename: secret.filename, url: `/api/x/${secret.filename}` });
    await REST_PATCH(config)(
      new Request(`http://admin.localhost:3000/api/documents/${doc.id}`, {
        method: "PATCH",
        body,
        headers: {
          Authorization: `JWT ${tokens.manager}`,
          "Content-Type": "application/json",
          "Content-Length": String(body.length),
        },
      }),
      { params: Promise.resolve({ slug: ["documents", String(doc.id)] }) },
    );
    const after = await payload.findByID({
      collection: "documents",
      id: doc.id,
      overrideAccess: true,
    });
    expect(after.filename).toBe(doc.filename);
  });
});

describe("who manages documents", () => {
  it.each(OUTSIDERS)("refuses any change by: %s", async (who) => {
    const doc = await create(true);
    await expect(create(true, who)).rejects.toThrow();
    await expect(
      payload.update({
        collection: "documents",
        id: doc.id,
        data: { isPublic: false },
        ...as(who),
      }),
    ).rejects.toThrow();
    await expect(
      payload.delete({ collection: "documents", id: doc.id, ...as(who) }),
    ).rejects.toThrow();
  });

  it.each(MANAGERS)("lets add, publish and delete: %s", async (who) => {
    const doc = await create(false, who);
    const published = await payload.update({
      collection: "documents",
      id: doc.id,
      data: { isPublic: true },
      ...as(who),
    });
    expect(published.isPublic).toBe(true);
    await payload.delete({ collection: "documents", id: doc.id, ...as(who) });
  });

  it("keeps documents on the association's site, even for a super admin", async () => {
    await expect(create(true, "admin", academy)).rejects.toThrow("site de l’association");
    const doc = await create(true);
    await expect(
      payload.update({
        collection: "documents",
        id: doc.id,
        data: { tenant: academy },
        ...as("admin"),
      }),
    ).rejects.toThrow("site de l’association");
  });
});

describe("the uploaded file", () => {
  const upload = (file: ReturnType<typeof pdfFile>) =>
    payload.create({
      collection: "documents",
      data: {
        title: "Fichier refusé",
        category: "other",
        documentDate: "2025-03-01T12:00:00.000Z",
        isPublic: true,
        tenant: association,
      },
      file,
      ...as("manager"),
    });

  it.each([
    ["an image named .pdf", pdfFile("image.pdf", Buffer.from("\x89PNG\r\n\x1a\n", "latin1"))],
    ["a web page named .pdf", pdfFile("page.pdf", Buffer.from("<script>alert(1)</script>"))],
    ["a PDF named .html", pdfFile("statuts.html")],
    ["a PDF cut short", pdfFile("coupe.pdf", syntheticPdf("x").subarray(0, 200))],
    [
      "a PDF over the limit",
      pdfFile("lourd.pdf", Buffer.concat([syntheticPdf("x"), Buffer.alloc(MAX_DOCUMENT_BYTES)])),
    ],
  ])("is refused, and nothing is written: %s", async (_label, file) => {
    const before = await readdir(documentsDir());
    await expect(upload(file)).rejects.toThrow();
    expect(await readdir(documentsDir())).toEqual(before);
  });

  it("is stored as a PDF whatever type the browser announces", async () => {
    const doc = await upload({ ...pdfFile("annonce.pdf"), mimetype: "text/html" });
    expect(doc.mimeType).toBe("application/pdf");
  });
});

it("seeds one private document, which visitors never see", async () => {
  const listed = (await listPublicDocuments()).map(({ title }) => title);
  for (const { title, isPublic } of SEED_DOCUMENTS) {
    expect(listed.includes(title)).toBe(isPublic);
  }
});
