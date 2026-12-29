import { sql } from "@payloadcms/db-postgres";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { getPayload, type Payload, type SendEmailOptions } from "payload";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import {
  queueMissingCompanyInvoices,
  settleCompanyInvoice,
} from "../../src/modules/catalog/services/company-invoices";
import { applyOrderToCompanySeats } from "../../src/modules/catalog/services/company-order-payment";
import { startCompanyOrder } from "../../src/modules/catalog/services/company-orders";
import type * as InvoicePdf from "../../src/modules/commerce/invoices/invoice-pdf";
import { processStripeEvent } from "../../src/modules/commerce/jobs/process-stripe-event";
import {
  exportInvoices,
  findInvoicesOfOrder,
  issueInvoice,
} from "../../src/modules/commerce/services/invoices";
import type { InvoicingTool } from "../../src/modules/commerce/services/invoicing-tool";
import { lockOrder } from "../../src/modules/commerce/services/orders";
import { invoicingToolFor } from "../../src/modules/commerce/services/site-invoicing-tool";
import { inTransaction } from "../../src/modules/commerce/services/transaction";
import config from "../../src/payload.config";
import type { CompanyOrder, Invoice, PublicSession } from "../../src/payload-types";
import { type ActingUser, deleteInvoices, findActingUser, loadSiteIds, type Site } from "./support";

// Invoices and credit notes (Task 7.4, AC-09, ADR-037) against a real database. Stripe is a stand-in: paying is covered by
// company-orders.test.ts, and these tests start where a payment is confirmed. People and companies are synthetic.
const request = { host: "upwilling.localhost:3000" };
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host })),
}));
const acting = vi.hoisted((): { user: unknown } => ({ user: null }));
vi.mock("../../src/modules/core/accounts/session", () => ({
  currentUser: () => Promise.resolve(acting.user),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
const drawing = vi.hoisted(() => ({ fails: false }));
vi.mock("../../src/modules/commerce/invoices/invoice-pdf", async (original) => {
  const real = await original<typeof InvoicePdf>();
  return {
    renderInvoicePdf: (...args: Parameters<typeof real.renderInvoicePdf>) =>
      drawing.fails ? Promise.reject(new Error("no font")) : real.renderInvoicePdf(...args),
  };
});

const { GET } = await import("../../src/app/(frontend)/compte/commandes/facture/[id]/route");

const DAY_MS = 86_400_000;
const PRICE = 145_000;
const LEGAL = {
  entityName: "Académie Exemple",
  legalForm: "SAS de test",
  address: "1 rue de l’Exemple\n00000 Exempleville",
  registration: "RCS Exempleville 000 000 000",
  vatNumber: "TVA de test",
  trainingDeclaration: "Déclaration de test",
};
const stripe = {
  checkout: {
    sessions: {
      create: () => Promise.resolve({ id: "cs_sim", url: "http://pay.localhost/x" }),
    },
  },
} as unknown as Stripe;

let payload: Payload;
let trainingId: number;
let counter = 0;
let emails: SendEmailOptions[];
let sendEmail: (message: SendEmailOptions) => Promise<unknown>;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
const buyers: ActingUser[] = [];
const buyer = (index = 0): ActingUser => {
  const found = buyers[index];
  if (found === undefined) {
    throw new Error(`no buyer ${String(index)}`);
  }
  return found;
};
const site = () => ({ tenant: "upwilling" as const, tenantId: tenantId.upwilling });

const execute = async (query: ReturnType<typeof sql>) =>
  (
    await (
      payload.db as unknown as {
        drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
      }
    ).drizzle.execute(query)
  ).rows;
const all = { sort: "id", depth: 0, pagination: false, overrideAccess: true } as const;
const invoices = async (): Promise<Invoice[]> =>
  (await payload.find({ collection: "invoices", ...all, showHiddenFields: true })).docs;
const at = <T>(list: readonly T[], index: number): T => {
  const found = list[index];
  if (found === undefined) {
    throw new Error(`nothing at ${String(index)}`);
  }
  return found;
};

const createSession = (): Promise<PublicSession> =>
  payload.create({
    collection: "public-sessions",
    data: {
      training: trainingId,
      status: "open",
      startsAt: new Date(Date.now() + 30 * DAY_MS).toISOString(),
      startsAt_tz: "Europe/Paris",
      endsAt: new Date(Date.now() + 30 * DAY_MS + 8 * 3_600_000).toISOString(),
      endsAt_tz: "Europe/Paris",
      location: "Salle de test",
      capacity: 50,
      tenant: tenantId.upwilling,
    },
    depth: 0,
    overrideAccess: true,
  });
const cancelSession = (id: number) =>
  payload.update({
    collection: "public-sessions",
    id,
    data: { status: "cancelled" },
    depth: 0,
    overrideAccess: true,
  });

/** A company order, paid as the webhook's job does. Its invoice is still to be made. */
async function paid({
  user = buyer(),
  session,
  seats = 2,
  unitPrice = PRICE,
  member = false,
}: {
  user?: ActingUser;
  session?: PublicSession;
  seats?: number;
  unitPrice?: number;
  member?: boolean;
} = {}): Promise<CompanyOrder> {
  const { id: sessionId } = session ?? (await createSession());
  const started = await startCompanyOrder(payload, stripe, site(), {
    user,
    sessionId,
    shownUnitPriceCents: unitPrice,
    order: {
      companyName: "Société Exemple",
      siren: "123456782",
      billingAddress: "2 rue de l’Exemple\n00000 Exempleville",
      contactName: "Prénom Exemple",
      participants: Array.from({ length: seats }, (_, index) => ({
        name: `Personne ${String(index)}`,
        email: `personne-${String(index)}@example.test`,
      })),
    },
    asked: { promoCode: "", member },
    home: "http://upwilling.localhost:3000",
  });
  if (!started.ok) {
    throw new Error(`refused: ${started.reason}`);
  }
  const read = () =>
    payload.findByID({
      collection: "company-orders",
      id: started.companyOrderId,
      depth: 0,
      overrideAccess: true,
    });
  const order = await read();
  const event = await payload.create({
    collection: "stripe-events",
    data: {
      tenant: tenantId.upwilling,
      eventId: `evt_invoice_${String(++counter)}`,
      type: "checkout.session.completed",
      sessionId: "cs_sim",
      orderReference: order.orderReference,
      paymentStatus: "paid",
      amountCents: order.totalCents,
      currency: "eur",
    },
    overrideAccess: true,
  });
  await processStripeEvent(payload, event.id, [applyOrderToCompanySeats([])]);
  return read();
}
const settle = (order: CompanyOrder) => settleCompanyInvoice(payload, order.id);
/** The document, then the email it queued. */
const runJobs = async () => {
  await payload.jobs.run({ limit: 50 });
  await payload.jobs.run({ limit: 50 });
};
const jobs = async () =>
  (
    await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { in: ["companyInvoice", "companyInvoiceEmail"] } },
      ...all,
    })
  ).docs.map(({ taskSlug, input }) => ({ taskSlug, input }));

async function textOf({ pdf }: Pick<Invoice, "pdf">): Promise<string> {
  const file = await getDocument({ data: new Uint8Array(Buffer.from(pdf, "base64")) }).promise;
  const { items } = await (await file.getPage(1)).getTextContent();
  return items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ")
    .replace(/\s+/gu, " ");
}
const setLegal = (legal: Partial<Record<keyof typeof LEGAL, string | null>>) =>
  payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: { legal },
    overrideAccess: true,
  });
const setSalesSettings = (changes: { confirmed?: boolean; vatRegime?: "standard" } = {}) =>
  payload.create({
    collection: "commerce-settings",
    data: {
      tenant: tenantId.upwilling,
      confirmed: true,
      confirmedBy: "Comptable de test, le 29/12/2026",
      vatRegime: "exempt_training",
      vatMention: "Mention validée de test",
      paymentTermsDays: 30,
      withdrawalDays: 14,
      firstPaymentMaxPercent: 30,
      ...changes,
    },
    overrideAccess: true,
  });
/** A refusal of the database, whichever layer wrapped it. */
const refusedByDatabase = (what: string) => ({
  cause: { message: expect.stringContaining(what) as string },
});

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  const { docs } = await payload.find({
    collection: "trainings",
    where: { slug: { equals: SEED_SESSION_TRAINING } },
    depth: 0,
    overrideAccess: true,
  });
  trainingId = at(docs, 0).id;
  await payload.update({
    collection: "trainings",
    id: trainingId,
    data: { onQuote: false, priceExclTaxCents: PRICE },
    overrideAccess: true,
  });
  for (let index = 0; index < 12; index += 1) {
    const user: unknown = await payload.db.create({
      collection: "users",
      data: { email: `acheteur-${String(index)}@example.test`, _verified: true },
    });
    buyers.push({ ...(user as ActingUser), collection: "users" });
  }
}, 120_000);

beforeEach(async () => {
  await deleteInvoices(payload);
  for (const collection of [
    "seat-reservations",
    "company-orders",
    "stripe-events",
    "orders",
    "commerce-settings",
    "reduced-rates",
    "memberships",
    "payload-jobs",
  ] as const) {
    await payload.db.deleteMany({ collection, where: { id: { exists: true } } });
  }
  drawing.fails = false;
  request.host = "upwilling.localhost:3000";
  emails = [];
  sendEmail = (message) => {
    emails.push(message);
    return Promise.resolve();
  };
  vi.spyOn(payload, "sendEmail").mockImplementation((message) => sendEmail(message));
  await setLegal(LEGAL);
});
afterAll(async () => {
  await payload.destroy();
});

describe("an invoice", () => {
  it("follows a confirmed order: numbered, a specimen, complete, emailed with its PDF", async () => {
    const order = await paid({ seats: 3 });
    expect(await invoices()).toEqual([]);
    expect(await jobs()).toEqual([
      { taskSlug: "companyInvoice", input: { companyOrderId: order.id } },
    ]);
    await runJobs();
    const [invoice, ...others] = await invoices();
    expect(others).toEqual([]);
    expect(invoice).toMatchObject({
      kind: "invoice",
      number: "SPECIMEN-000001",
      specimen: true,
      customerName: "Société Exemple",
      totalCents: 3 * PRICE,
      orderReference: order.orderReference,
      account: buyer().id,
      dueOn: null,
      corrects: null,
      paidOn: expect.any(String) as string,
      emailedAt: expect.any(String) as string,
    });
    const text = await textOf(at(await invoices(), 0));
    for (const part of [
      "SPÉCIMEN — sans valeur",
      "Facture n° SPECIMEN-000001",
      "Académie Exemple",
      "1 rue de l’Exemple, 00000 Exempleville",
      "RCS Exempleville 000 000 000",
      "Déclaration de test",
      "TVA de test",
      "Société Exemple",
      "2 rue de l’Exemple",
      "SIREN 123456782",
      order.trainingTitle,
      "Salle de test",
      "1 450,00 €",
      "4 350,00 €",
      "par carte bancaire",
      "[Mention provisoire] Exonération de TVA",
      "Reste à payer 0,00 €",
      order.orderReference,
    ]) {
      expect(text).toContain(part);
    }
    // The company's accounts need not know who came.
    expect(text).not.toMatch(/Personne 0|Prénom Exemple/);
    expect(emails.at(-1)).toMatchObject({
      to: buyer().email,
      subject: expect.stringContaining("Votre facture n° SPECIMEN-000001") as string,
      attachments: [
        {
          filename: "facture-SPECIMEN-000001.pdf",
          content: Buffer.from(invoice?.pdf ?? "", "base64"),
          contentType: "application/pdf",
        },
      ],
    });
    expect(emails.at(-1)?.text).toContain(`/compte/commandes/${String(order.id)}`);
    expect(emails.at(-1)?.text).toContain("aucune valeur");
  });

  it("shows the reduction the order got, to the cent, and not who is a member", async () => {
    await payload.create({
      collection: "reduced-rates",
      data: {
        tenant: tenantId.upwilling,
        groupRates: [{ minSeats: 3, percent: 33 }],
        memberPercent: 7,
      },
      overrideAccess: true,
    });
    const group = await paid({ seats: 3, unitPrice: 97_150 });
    await settle(group);
    const text = await textOf(at(await invoices(), 0));
    for (const part of ["1 450,00 €", "4 350,00 €", "-478,50 €", "-1 435,50 €", "2 914,50 €"]) {
      expect(text).toContain(part);
    }
    expect(text).toContain("Tarif groupe, dès 3 personnes");
    expect(at(await invoices(), 0).totalCents).toBe(group.totalCents);

    await payload.create({
      collection: "memberships",
      data: {
        tenant: tenantId.careerboost,
        status: "active",
        member: buyer(1).id,
        planName: "Formule de test",
        amountCents: 1_000,
        durationMonths: 12,
        startsAt: new Date(Date.now() - DAY_MS).toISOString(),
        endsAt: new Date(Date.now() + 90 * DAY_MS).toISOString(),
        paidAt: new Date(Date.now() - DAY_MS).toISOString(),
        orderReference: `adhesion-test-${String(++counter)}`,
      },
      overrideAccess: true,
    });
    await settle(await paid({ user: buyer(1), seats: 1, unitPrice: 134_850, member: true }));
    const member = await textOf(at(await invoices(), 1));
    expect(member).toContain("Réduction par personne : tarif réduit");
    expect(member).not.toMatch(/membre|Career Boost/i);
  });

  it("is not made for an order that waits, was given up, or was paid without its seats", async () => {
    const order = await paid();
    for (const status of ["pending_payment", "cancelled", "to_refund"] as const) {
      await execute(
        sql`UPDATE "company_orders" SET "status" = ${status}::"enum_company_orders_status",
          "paid_at" = ${status === "to_refund" ? new Date().toISOString() : null}::timestamptz`,
      );
      expect(await settle(order), status).toBeNull();
    }
    expect(await invoices()).toEqual([]);
  });

  it("nothing entered or changed later alters it", async () => {
    const order = await paid();
    await settle(order);
    const before = await invoices();
    await setLegal({ entityName: "Autre nom", address: "Ailleurs" });
    await setSalesSettings();
    await payload.update({
      collection: "trainings",
      id: trainingId,
      data: { priceExclTaxCents: PRICE },
      overrideAccess: true,
    });
    expect(await settle(order)).toBeNull();
    expect(await invoices()).toEqual(before);
  });

  it("is refused when its lines do not add up to what was paid, or once VAT is charged", async () => {
    const order = await paid();
    await execute(sql`UPDATE "orders" SET "total_cents" = "total_cents" + 1`);
    await expect(settle(order)).rejects.toThrow("do not add up");
    await execute(sql`UPDATE "orders" SET "total_cents" = "total_cents" - 1`);
    await setSalesSettings({ vatRegime: "standard" });
    await expect(settle(order)).rejects.toThrow("before the academy charged VAT");
    expect(await invoices()).toEqual([]);
  });
});

describe("numbers", () => {
  it("one invoice, whatever is retried or runs at the same moment", async () => {
    const order = await paid();
    const issued = await Promise.all(Array.from({ length: 6 }, () => settle(order)));
    expect(issued.filter((kind) => kind !== null)).toEqual(["invoice"]);
    expect(await settle(order)).toBeNull();
    expect((await invoices()).map(({ number }) => number)).toEqual(["SPECIMEN-000001"]);
    await runJobs();
    // The confirmation, and one invoice.
    expect(emails.filter(({ attachments }) => attachments !== undefined)).toHaveLength(1);
  });

  it("more at the same moment than database connections: neither gap nor double", async () => {
    const session = await createSession();
    const orders: CompanyOrder[] = [];
    for (const user of buyers) {
      orders.push(await paid({ user, session, seats: 1 }));
    }
    // Each asked for twice.
    await Promise.all([...orders, ...orders].map(settle));
    const made = await invoices();
    expect(made.map(({ sequence }) => sequence).toSorted((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      orders.map((_, index) => index + 1),
    );
    expect(new Set(made.map(({ orderReference }) => orderReference)).size).toBe(orders.length);
    // Credit notes take the following numbers of the same series.
    await cancelSession(session.id);
    await Promise.all([...orders, ...orders].map(settle));
    expect(
      (await invoices()).map(({ sequence }) => sequence).toSorted((a, b) => (a ?? 0) - (b ?? 0)),
    ).toEqual(Array.from({ length: 2 * orders.length }, (_, index) => index + 1));
  }, 90_000);

  it("a failure gives its number back, and queues no email", async () => {
    const first = await paid();
    const second = await paid({ user: buyer(1) });
    drawing.fails = true;
    await expect(settle(first)).rejects.toThrow("no font");
    expect(await invoices()).toEqual([]);
    expect(await jobs()).not.toContainEqual(
      expect.objectContaining({ taskSlug: "companyInvoiceEmail" }),
    );
    drawing.fails = false;
    await settle(second);
    await settle(first);
    expect(
      (await invoices()).map(({ number, orderReference }) => [number, orderReference]),
    ).toEqual([
      ["SPECIMEN-000001", second.orderReference],
      ["SPECIMEN-000002", first.orderReference],
    ]);
  });

  it("each legal entity has its own", async () => {
    const order = await paid();
    await settle(order);
    const association = { tenant: "careerboost" as const, tenantId: tenantId.careerboost };
    const issued = await inTransaction(payload, async (req) =>
      (await invoicingToolFor(req, association)).issueInvoice(req, {
        site: association,
        reference: "test",
        facts: {
          seller: ["Association Exemple"],
          buyer: { name: "X", address: "Y", siren: "123456782" },
          lines: [{ label: "Test", quantity: 1, unitPriceCents: 100 }],
          vatMention: "Mention de test",
          settlement: { status: "paid", paidOn: "2026-12-29", means: "test" },
          orderReference: "test",
        },
      }),
    );
    expect(issued.number).toBe("SPECIMEN-000001");
  });
});

describe("production", () => {
  const inProduction = (order: CompanyOrder) =>
    inTransaction(payload, (req) => invoicingToolFor(req, site(), "production")).then((tool) =>
      settleCompanyInvoice(payload, order.id, tool),
    );

  it("makes no invoice before the accountant's validation, then real ones with numbers of their own", async () => {
    const first = await paid();
    await expect(inProduction(first)).rejects.toThrow("not validated");
    await settle(first);
    await setSalesSettings();
    await inProduction(await paid({ user: buyer(1) }));
    const [specimen, real] = await invoices();
    expect(specimen?.number).toBe("SPECIMEN-000001");
    expect(real).toMatchObject({ number: "UW-000001", specimen: false });
    const text = await textOf(at(await invoices(), 1));
    expect(text).toContain("Mention validée de test.");
    expect(text).not.toMatch(/SP[ÉE]CIMEN|provisoire/);
  });
});

describe("a credit note", () => {
  it("follows the cancelled session: whole amount, linked, and says what the invoice said", async () => {
    const session = await createSession();
    const order = await paid({ session });
    await runJobs();
    await setLegal({ entityName: "Autre nom" });
    emails = [];
    await cancelSession(session.id);
    await runJobs();
    const [invoice, creditNote, ...others] = await invoices();
    expect(others).toEqual([]);
    expect(creditNote).toMatchObject({
      kind: "credit_note",
      number: "SPECIMEN-000002",
      corrects: invoice?.id,
      totalCents: 2 * PRICE,
      orderReference: order.orderReference,
      account: buyer().id,
      paidOn: null,
    });
    const text = await textOf(at(await invoices(), 1));
    for (const part of [
      "Avoir n° SPECIMEN-000002",
      "la facture n° SPECIMEN-000001 du",
      "en totalité",
      "session annulée par l’académie",
      "À vous rembourser 2 900,00 €",
      "Académie Exemple",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("Autre nom");
    const sent = emails.filter(({ attachments }) => attachments !== undefined);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      subject: expect.stringContaining("Votre avoir n° SPECIMEN-000002") as string,
      attachments: [{ filename: "avoir-SPECIMEN-000002.pdf" }],
    });
  });

  it("is made once, whatever is retried or runs at the same moment", async () => {
    const session = await createSession();
    const order = await paid({ session });
    await settle(order);
    await cancelSession(session.id);
    const issued = await Promise.all(Array.from({ length: 6 }, () => settle(order)));
    expect(issued.filter((kind) => kind !== null)).toEqual(["credit_note"]);
    expect(await invoices()).toHaveLength(2);
  });

  it("invoicing while the session is cancelled never leaves an invoice alone", async () => {
    for (let round = 0; round < 5; round += 1) {
      const session = await createSession();
      const order = await paid({ session, user: buyer(round) });
      await Promise.all([settle(order), cancelSession(session.id)]);
      // The cancellation queued a job as well.
      await settle(order);
      const kinds = (await invoices())
        .filter(({ orderReference }) => orderReference === order.orderReference)
        .map(({ kind }) => kind);
      expect([[], ["invoice", "credit_note"]]).toContainEqual(kinds);
    }
  });
});

describe("an issued document is final", () => {
  it("for everybody, by the database itself", async () => {
    const session = await createSession();
    const order = await paid({ session });
    await settle(order);
    const { id } = at(await invoices(), 0);
    const final = refusedByDatabase("neither changed nor deleted");
    for (const change of [
      sql`UPDATE "invoices" SET "total_cents" = 1`,
      sql`UPDATE "invoices" SET "number" = 'X'`,
      sql`UPDATE "invoices" SET "content" = '{}'`,
      sql`UPDATE "invoices" SET "pdf" = 'x'`,
      sql`UPDATE "invoices" SET "specimen" = false`,
      sql`UPDATE "invoices" SET "paid_on" = NULL`,
      sql`UPDATE "invoices" SET "account_id" = ${buyer(1).id}`,
      sql`DELETE FROM "invoices"`,
      sql`TRUNCATE "invoices" CASCADE`,
      // The link to the order would be emptied.
      sql`DELETE FROM "orders"`,
    ]) {
      await expect(execute(change)).rejects.toMatchObject(final);
    }
    // Even the application, as the system.
    await expect(
      payload.update({
        collection: "invoices",
        id,
        data: { customerName: "Autre" },
        overrideAccess: true,
      }),
    ).rejects.toThrow();
    await expect(
      payload.db.deleteOne({ collection: "invoices", where: { id: { equals: id } } }),
    ).rejects.toThrow();
    // What happens to it afterwards is noted once.
    await execute(sql`UPDATE "invoices" SET "emailed_at" = now()`);
    await expect(
      execute(sql`UPDATE "invoices" SET "emailed_at" = now() + interval '1 day'`),
    ).rejects.toMatchObject(final);
    expect(at(await invoices(), 0)).toMatchObject({ number: "SPECIMEN-000001" });
  });

  it("only the payment of an unpaid invoice may still be noted, once (Task 7.3)", async () => {
    const order = await paid();
    const issued = await inTransaction(payload, async (req) =>
      issueInvoice(req, {
        site: site(),
        order: await lockOrder(req, tenantId.upwilling, order.orderReference),
        accountId: null,
        facts: {
          seller: ["Académie Exemple"],
          buyer: { name: "Société Exemple", address: "Ici", siren: "123456782" },
          lines: [{ label: "Test", quantity: 1, unitPriceCents: order.totalCents }],
          vatMention: "Mention de test",
          settlement: { status: "due", dueOn: "2027-01-28" },
          orderReference: order.orderReference,
          purchaseOrderNumber: "BC-TEST-1",
        },
      }),
    );
    expect(issued).toMatchObject({ paidOn: null, dueOn: "2027-01-28T12:00:00.000Z" });
    const text = await textOf(at(await invoices(), 0));
    expect(text).toContain("À payer au plus tard le : 28 janvier 2027");
    expect(text).toContain("BC-TEST-1");
    await execute(sql`UPDATE "invoices" SET "paid_on" = '2027-01-10T12:00:00Z'`);
    await expect(
      execute(sql`UPDATE "invoices" SET "paid_on" = '2027-01-11T12:00:00Z'`),
    ).rejects.toMatchObject(refusedByDatabase("neither changed nor deleted"));
  });

  it("the database refuses a second one, a partial credit note, or one without an invoice", async () => {
    const order = await paid();
    await settle(order);
    const copy = (values: ReturnType<typeof sql>) =>
      execute(sql`INSERT INTO "invoices" ("tenant_id", "customer_name", "issued_on", "order_reference",
          "order_id", "specimen", "content", "pdf", "number", "kind", "corrects_id", "total_cents", "paid_on")
        SELECT "tenant_id", "customer_name", "issued_on", "order_reference",
          "order_id", "specimen", "content", "pdf", ${values} FROM "invoices" WHERE "kind" = 'invoice'`);
    const constraint = (name: string) => ({ cause: { constraint: name } });
    await expect(copy(sql`'X-1', 'invoice', NULL, "total_cents", "paid_on"`)).rejects.toMatchObject(
      constraint("order_kind_idx"),
    );
    await expect(
      copy(sql`'X-1', 'credit_note', "id", "total_cents" - 1, NULL`),
    ).rejects.toMatchObject(constraint("invoices_corrects_whole_fk"));
    await expect(copy(sql`'X-1', 'credit_note', NULL, "total_cents", NULL`)).rejects.toMatchObject(
      constraint("invoices_kind_fields"),
    );
    await expect(
      copy(sql`"number", 'credit_note', "id", "total_cents", NULL`),
    ).rejects.toMatchObject(constraint("tenant_number_idx"));
    await copy(sql`'X-1', 'credit_note', "id", "total_cents", NULL`);
  });
});

describe("the email", () => {
  const withFile = () => emails.filter(({ attachments }) => attachments !== undefined);

  it("a refused email is tried again with the same document", async () => {
    await settle(await paid());
    const works = sendEmail;
    sendEmail = () => Promise.reject(new Error("smtp is down"));
    await runJobs();
    expect(at(await invoices(), 0).emailedAt).toBeFalsy();
    sendEmail = works;
    await execute(sql`UPDATE "payload_jobs" SET "wait_until" = NULL`);
    await runJobs();
    expect(withFile()).toHaveLength(1);
    expect(await invoices()).toHaveLength(1);
  });

  it("queued several times, it leaves once", async () => {
    await settle(await paid());
    const { id } = at(await invoices(), 0);
    for (let index = 0; index < 3; index += 1) {
      await payload.jobs.queue({ task: "companyInvoiceEmail", input: { invoiceId: id } });
    }
    await runJobs();
    expect(withFile()).toHaveLength(1);
  });
});

describe("who reads them", () => {
  it("the buyer, the academy's managers and super admins; for anybody else they do not exist", async () => {
    const order = await paid();
    await settle(order);
    const { id, pdf } = at(await invoices(), 0);
    const staffAccount = async (email: string, tenant: number, role: "editor" | "manager") => {
      await payload.create({
        collection: "users",
        data: {
          email,
          password: "synthetic-password-1",
          roles: ["staff"],
          tenants: [{ tenant, role }],
          _verified: true,
        },
        overrideAccess: true,
      });
      return findActingUser(payload, email);
    };
    const admin = await findActingUser(payload, SEED_ADMIN.email);
    const manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
    const readers = [buyer(), manager, admin];
    const refused = [
      buyer(1),
      await staffAccount("redaction@example.test", tenantId.upwilling, "editor"),
      await staffAccount("responsable-asso@example.test", tenantId.careerboost, "manager"),
      await findActingUser(payload, SEED_STAFF.careerboost.email),
      await findActingUser(payload, SEED_TRAINER.email),
      await findActingUser(payload, SEED_PUBLIC.email),
      null,
    ];
    const download = (rawId = String(id)) =>
      GET(new Request("http://upwilling.localhost:3000/x"), {
        params: Promise.resolve({ id: rawId }),
      });
    for (const user of readers) {
      acting.user = user;
      const answer = await download();
      expect(answer.status).toBe(200);
      expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
      expect(answer.headers.get("Content-Type")).toBe("application/pdf");
      expect(answer.headers.get("Content-Disposition")).toContain("facture-SPECIMEN-000001.pdf");
      expect(Buffer.from(await answer.arrayBuffer()).toString("base64")).toBe(pdf);
      expect(await findInvoicesOfOrder(payload, user, order.orderReference)).toEqual([
        { id, kind: "invoice", number: "SPECIMEN-000001" },
      ]);
    }
    for (const user of refused) {
      acting.user = user;
      const answer = await download();
      expect([answer.status, await answer.text()]).toEqual([404, ""]);
      if (user !== null) {
        expect(await findInvoicesOfOrder(payload, user, order.orderReference)).toEqual([]);
      }
    }
    acting.user = buyer();
    for (const rawId of ["0", "-1", "1e3", "abc", "", "99999999999", String(id + 1)]) {
      expect((await download(rawId)).status, rawId).toBe(404);
    }
    // The association's site has no such address.
    request.host = "careerboost.localhost:3000";
    await expect(download()).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });

    for (const user of [...readers, ...refused]) {
      const as = {
        collection: "invoices",
        overrideAccess: false,
        ...(user === null ? {} : { user }),
      } as const;
      await expect(payload.update({ ...as, id, data: { number: "X" } })).rejects.toMatchObject({
        status: 403,
      });
      await expect(payload.delete({ ...as, id })).rejects.toMatchObject({ status: 403 });
      await expect(
        payload.create({ ...as, data: { ...at(await invoices(), 0), number: "X" } }),
      ).rejects.toMatchObject({ status: 403 });
    }
    // The file is in no answer of the API, whoever asks.
    const { docs } = await payload.find({
      collection: "invoices",
      user: admin,
      overrideAccess: false,
    });
    expect(docs).toHaveLength(1);
    expect(docs[0]).not.toHaveProperty("pdf");
  });

  it("stay for the managers when the buyer's account is deleted", async () => {
    const email = "ancien-acheteur@example.test";
    const created: unknown = await payload.db.create({
      collection: "users",
      data: { email, _verified: true },
    });
    const user = { ...(created as ActingUser), collection: "users" as const };
    await settle(await paid({ user }));
    expect(await exportInvoices(payload, tenantId.upwilling, user.id)).toMatchObject([
      { kind: "invoice", number: "SPECIMEN-000001", totalCents: 2 * PRICE },
    ]);
    expect(await exportInvoices(payload, tenantId.careerboost, user.id)).toEqual([]);
    await payload.db.deleteOne({ collection: "users", where: { id: { equals: user.id } } });
    expect(await invoices()).toMatchObject([{ account: null, customerName: "Société Exemple" }]);
  });
});

describe("what a long outage left behind", () => {
  const missing = async (now: Date) => {
    await payload.db.deleteMany({ collection: "payload-jobs", where: { id: { exists: true } } });
    await queueMissingCompanyInvoices(payload, now);
    return jobs();
  };

  it("is queued again after an hour: invoices, credit notes, emails; nothing else", async () => {
    const later = new Date(Date.now() + 2 * 3_600_000);
    const session = await createSession();
    const order = await paid({ session });
    const settleJob = [{ taskSlug: "companyInvoice", input: { companyOrderId: order.id } }];
    expect(await missing(new Date())).toEqual([]);
    expect(await missing(later)).toEqual(settleJob);
    await settle(order);
    const { id } = at(await invoices(), 0);
    const emailJob = { taskSlug: "companyInvoiceEmail", input: { invoiceId: id } };
    expect(await missing(later)).toEqual([emailJob]);
    expect(await missing(new Date(Date.now() + 8 * DAY_MS))).toEqual([]);
    await runJobs();
    expect(await missing(later)).toEqual([emailJob]);
    await payload.jobs.run({ limit: 50 });
    expect(await missing(later)).toEqual([]);
    await cancelSession(session.id);
    expect(await missing(later)).toEqual(settleJob);
    await settle(order);
    await execute(sql`UPDATE "invoices" SET "emailed_at" = now() WHERE "emailed_at" IS NULL`);
    expect(await missing(later)).toEqual([]);
  });

  it("an order cancelled before its invoice gets neither", async () => {
    const session = await createSession();
    const order = await paid({ session });
    await cancelSession(session.id);
    expect(await settle(order)).toBeNull();
    expect(await missing(new Date(Date.now() + 2 * 3_600_000))).toEqual([]);
  });
});

/** Stands for the real tool: its own numbers, its own file, and it remembers what it was asked. */
it("another tool can take over without any change to the orders", async () => {
  const asked: string[] = [];
  const known = new Map<string, string>();
  const issue: InvoicingTool["issueInvoice"] = (_req, { reference }) => {
    asked.push(reference);
    const number = known.get(reference) ?? `OUTIL-${String(known.size + 1)}`;
    known.set(reference, number);
    return Promise.resolve({
      number,
      issuedOn: "2026-12-29",
      specimen: false,
      sequence: null,
      pdf: Buffer.from("%PDF-outil"),
    });
  };
  const tool: InvoicingTool = {
    issueInvoice: issue,
    issueCreditNote: issue,
    markPaid: () => Promise.resolve(),
  };
  const session = await createSession();
  const order = await paid({ session });
  expect(await settleCompanyInvoice(payload, order.id, tool)).toBe("invoice");
  expect(await settleCompanyInvoice(payload, order.id, tool)).toBeNull();
  await cancelSession(session.id);
  expect(await settleCompanyInvoice(payload, order.id, tool)).toBe("credit_note");
  expect((await invoices()).map(({ number }) => number)).toEqual(["OUTIL-1", "OUTIL-2"]);
  expect(asked).toEqual([order.orderReference, `${order.orderReference}-avoir`]);
});

it("our own series goes on after documents numbered by another tool", async () => {
  const elsewhere = () =>
    Promise.resolve({
      number: "OUTIL-1",
      issuedOn: "2026-12-29",
      specimen: true,
      sequence: null,
      pdf: Buffer.from("%PDF-outil"),
    });
  const tool: InvoicingTool = {
    issueInvoice: elsewhere,
    issueCreditNote: elsewhere,
    markPaid: () => Promise.resolve(),
  };
  await settle(await paid());
  await settleCompanyInvoice(payload, (await paid()).id, tool);
  await settle(await paid());
  expect((await invoices()).map(({ number }) => number)).toEqual([
    "SPECIMEN-000001",
    "OUTIL-1",
    "SPECIMEN-000002",
  ]);
});
