import { sql } from "@payloadcms/db-postgres";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createLocalReq, getPayload, type Payload, type SendEmailOptions } from "payload";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { addDays } from "../../src/modules/catalog/company-orders/transfer";
import {
  queueMissingCompanyInvoices,
  settleCompanyInvoice,
} from "../../src/modules/catalog/services/company-invoices";
import { eraseUnpaidCompanyOrders } from "../../src/modules/catalog/services/company-order-data";
import {
  applyOrderToCompanySeats,
  type ConfirmedSeats,
} from "../../src/modules/catalog/services/company-order-payment";
import { findOwnCompanyOrders } from "../../src/modules/catalog/services/company-order-views";
import {
  cancelCompanyOrder,
  resumeCompanyPayment,
  startCompanyOrder,
} from "../../src/modules/catalog/services/company-orders";
import {
  cancelAwaitedTransfer,
  recordTransfer,
  remindAwaitedTransfers,
} from "../../src/modules/catalog/services/company-transfers";
import { expireOverdueReservations } from "../../src/modules/catalog/services/seats";
import { dayToDate, parisDay, type Day } from "../../src/modules/commerce";
import { findTransferInstructions } from "../../src/modules/commerce/services/invoices";
import config from "../../src/payload.config";
import type { CompanyOrder, Invoice, PublicSession } from "../../src/payload-types";
import { type ActingUser, deleteInvoices, findActingUser, loadSiteIds, type Site } from "./support";

// Orders paid by transfer (Task 7.3, AC-08, ADR-042) against a real database. People, companies and bank details are synthetic:
// the IBAN is made of zeros, with the control digits that let it pass the check.
const request = vi.hoisted(() => ({ host: "upwilling.localhost:3000", ip: "203.0.113.1" }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host, "x-real-ip": request.ip })),
}));
const acting = vi.hoisted((): { user: unknown } => ({ user: null }));
vi.mock("../../src/modules/core/accounts/session", () => ({
  currentUser: () => Promise.resolve(acting.user),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const { startCompanyOrderAction } =
  await import("../../src/modules/catalog/server/company-order-actions");

const PRICE = 45_000;
const HOME = "http://upwilling.localhost:3000";
const BANK = { holder: "Académie Exemple", iban: `FR76${"0".repeat(23)}`, bic: "TESTFRPP" };
/** A card's page for the orders that are not by transfer. It counts its calls: a transfer must make none. */
const opened = vi.fn(() => Promise.resolve({ id: "cs_sim", url: "http://pay.localhost/x" }));
const stripe = {
  checkout: { sessions: { create: opened } },
} as unknown as Stripe;

let payload: Payload;
let trainingId: number;
let manager: ActingUser;
let emails: SendEmailOptions[];
let confirmed: ConfirmedSeats[];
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
const today = (): Day => parisDay(new Date());
/** Noon in UTC, that many days from now. */
const noonIn = (days: number): Date => dayToDate(addDays(today(), days));

const createSession = (changes: Partial<PublicSession> = {}, inDays = 60) =>
  payload.create({
    collection: "public-sessions",
    data: {
      training: trainingId,
      status: "open",
      startsAt: noonIn(inDays).toISOString(),
      startsAt_tz: "Europe/Paris",
      endsAt: new Date(noonIn(inDays).getTime() + 4 * 3_600_000).toISOString(),
      endsAt_tz: "Europe/Paris",
      location: "Salle de test",
      capacity: 3,
      tenant: tenantId.upwilling,
      ...changes,
    },
    depth: 0,
    overrideAccess: true,
  });

type Changes = {
  user?: ActingUser;
  seats?: number;
  byCard?: boolean;
  purchaseOrderNumber?: string | null;
  deployEnv?: "local" | "production";
};
const start = (
  sessionId: number,
  {
    user = buyer(),
    seats = 2,
    byCard = false,
    purchaseOrderNumber = null,
    deployEnv,
  }: Changes = {},
) =>
  startCompanyOrder(
    payload,
    stripe,
    site(),
    {
      user,
      sessionId,
      shownUnitPriceCents: PRICE,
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
      asked: { promoCode: "", member: false },
      ...(byCard ? {} : { transfer: { purchaseOrderNumber } }),
      home: HOME,
    },
    new Date(),
    deployEnv,
  );
const all = { sort: "id", depth: 0, pagination: false, overrideAccess: true } as const;
const read = (id: number): Promise<CompanyOrder> =>
  payload.findByID({ collection: "company-orders", id, depth: 0, overrideAccess: true });
async function place(session?: PublicSession, changes?: Changes): Promise<CompanyOrder> {
  const result = await start((session ?? (await createSession())).id, changes);
  if (!result.ok) {
    throw new Error(`refused: ${result.reason}`);
  }
  return read(result.companyOrderId);
}
const seatStates = async (order: CompanyOrder) =>
  (
    await payload.find({
      collection: "seat-reservations",
      where: { companyOrder: { equals: order.id } },
      ...all,
    })
  ).docs.map(({ status }) => status);
const paymentOf = async ({ orderReference }: CompanyOrder) =>
  (
    await payload.find({
      collection: "orders",
      where: { reference: { equals: orderReference } },
      ...all,
    })
  ).docs[0];
const invoices = async (): Promise<Invoice[]> =>
  (await payload.find({ collection: "invoices", ...all, showHiddenFields: true })).docs;
const notices = async () =>
  (
    await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "companyOrderNotice" } },
      ...all,
      sort: "createdAt",
      showHiddenFields: true,
    })
  ).docs.map(({ input }) => (input as { message: string }).message);
const forgetJobs = () =>
  payload.db.deleteMany({ collection: "payload-jobs", where: { id: { exists: true } } });
/** The documents, then the emails they queued. */
const runJobs = async () => {
  await payload.jobs.run({ limit: 50 });
  await payload.jobs.run({ limit: 50 });
};
async function textOf({ pdf }: Pick<Invoice, "pdf">): Promise<string> {
  const file = await getDocument({ data: new Uint8Array(Buffer.from(pdf, "base64")) }).promise;
  const { items } = await (await file.getPage(1)).getTextContent();
  return items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ")
    .replace(/\s+/gu, " ");
}

const textSent = (index: number): string => {
  const text = emails[index]?.text;
  return typeof text === "string" ? text : "";
};
/** The daily check looks at what is still missing after an hour. */
const checkInvoicesLater = () =>
  queueMissingCompanyInvoices(payload, new Date(Date.now() + 2 * 3_600_000));

const handlers = [
  applyOrderToCompanySeats([
    (_req, seats) => {
      confirmed.push(seats);
      return Promise.resolve();
    },
  ]),
];
const record = (
  order: Pick<CompanyOrder, "id" | "totalCents">,
  changes: { amountCents?: number; receivedOn?: Day } = {},
  now?: Date,
) =>
  recordTransfer(
    payload,
    order.id,
    {
      amountCents: order.totalCents,
      receivedOn: parisDay(now ?? new Date()),
      managerId: manager.id,
      ...changes,
    },
    handlers,
    now,
  );
const setSwitches = (features: { companyOrders: boolean; bankTransfers: boolean | null }) =>
  payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: { features },
    overrideAccess: true,
  });
const salesSettings = {
  confirmed: true,
  confirmedBy: "Comptable de test, le 29/12/2026",
  vatRegime: "exempt_training",
  vatMention: "Mention de test",
  paymentTermsDays: 30,
  withdrawalDays: 14,
  firstPaymentMaxPercent: 30,
} as const;
const setBank = (changes: { iban?: string | null } = {}) =>
  payload.create({
    collection: "commerce-settings",
    data: {
      tenant: tenantId.upwilling,
      ...salesSettings,
      bankHolder: BANK.holder,
      iban: BANK.iban,
      bic: BANK.bic,
      ...changes,
    },
    overrideAccess: true,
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
  trainingId = docs[0]?.id ?? 0;
  await payload.update({
    collection: "trainings",
    id: trainingId,
    data: { onQuote: false, priceExclTaxCents: PRICE },
    overrideAccess: true,
  });
  await payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: {
      contactEmail: "contact@example.test",
      legal: {
        entityName: "Académie Exemple",
        legalForm: "SAS de test",
        address: "1 rue de l’Exemple",
        registration: "RCS de test",
        trainingDeclaration: "Déclaration de test",
      },
    },
    overrideAccess: true,
  });
  manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
  for (let index = 0; index < 6; index += 1) {
    const user: unknown = await payload.db.create({
      collection: "users",
      data: { email: `acheteur-${String(index)}@example.test`, _verified: true },
    });
    buyers.push({ ...(user as ActingUser), collection: "users" });
  }
}, 120_000);

beforeEach(async () => {
  acting.user = buyer();
  opened.mockClear();
  confirmed = [];
  emails = [];
  await setSwitches({ companyOrders: true, bankTransfers: true });
  await deleteInvoices(payload);
  for (const collection of [
    "seat-reservations",
    "company-orders",
    "stripe-events",
    "orders",
    "commerce-settings",
    "payload-jobs",
  ] as const) {
    await payload.db.deleteMany({ collection, where: { id: { exists: true } } });
  }
  await setBank();
  vi.spyOn(payload, "sendEmail").mockImplementation((message) => {
    emails.push(message);
    return Promise.resolve();
  });
});
afterAll(async () => {
  await payload.destroy();
});

describe("an order by transfer", () => {
  it("holds its seats, and gets at once an invoice to pay with the account and the purchase order", async () => {
    const order = await place(undefined, { purchaseOrderNumber: "BC-2027-15" });
    expect(order).toMatchObject({
      status: "pending_payment",
      paymentMethod: "transfer",
      purchaseOrderNumber: "BC-2027-15",
      dueOn: noonIn(30).toISOString(),
      heldUntil: noonIn(37).toISOString(),
      paidAt: null,
    });
    expect(await seatStates(order)).toEqual(["held", "held"]);
    expect(opened).not.toHaveBeenCalled();
    expect(await findTransferInstructions(payload, buyer(), order.orderReference)).toBeNull();

    await runJobs();
    const [invoice, ...others] = await invoices();
    expect(others).toEqual([]);
    if (invoice === undefined) {
      throw new Error("no invoice");
    }
    expect(invoice).toMatchObject({
      kind: "invoice",
      totalCents: 2 * PRICE,
      dueOn: noonIn(30).toISOString(),
      paidOn: null,
    });
    const text = await textOf(invoice);
    for (const part of [
      "BC-2027-15",
      "À payer au plus tard le",
      "par virement bancaire",
      "FR76 0000 0000 0000 0000 0000 000",
      BANK.bic,
      "Reste à payer 900,00 €",
    ]) {
      expect(text).toContain(part);
    }
    expect(emails.map(({ to }) => to)).toEqual([buyer().email]);
    expect(emails[0]?.subject).toContain("Votre facture à payer");
    expect(textSent(0)).not.toContain("FR76");

    // The order's page says what the invoice says, to its buyer only.
    expect(await findTransferInstructions(payload, buyer(), order.orderReference)).toEqual({
      invoiceNumber: invoice.number,
      bank: BANK,
    });
    expect(await findTransferInstructions(payload, buyer(1), order.orderReference)).toBeNull();
    expect(await findOwnCompanyOrders(payload, site(), buyer())).toMatchObject([
      {
        payableUntil: null,
        purchaseOrderNumber: "BC-2027-15",
        transfer: { dueOn: addDays(today(), 30), heldUntil: addDays(today(), 37) },
      },
    ]);
  });

  it("shows a placeholder while nobody entered the account, except in production: refused", async () => {
    await payload.db.deleteMany({
      collection: "commerce-settings",
      where: { id: { exists: true } },
    });
    await setBank({ iban: null });
    const session = await createSession();
    expect(await start(session.id, { deployEnv: "production" })).toEqual({
      ok: false,
      reason: "noTransfer",
    });
    await place(session);
    await runJobs();
    const [invoice] = await invoices();
    expect(await textOf(invoice ?? { pdf: "" })).toContain("[À compléter : IBAN]");
  });

  it("is refused when the session is near, or when the buyer has three already; a card is not", async () => {
    const near = await createSession({}, 9);
    expect(await start(near.id)).toEqual({ ok: false, reason: "noTransfer" });
    expect(await start(near.id, { byCard: true })).toMatchObject({ ok: true });
    for (let index = 0; index < 3; index += 1) {
      await place();
    }
    const fourth = await createSession();
    expect(await start(fourth.id)).toEqual({ ok: false, reason: "tooManyTransfers" });
    expect(await start(fourth.id, { byCard: true })).toMatchObject({ ok: true });
    expect(await start(fourth.id, { user: buyer(1), seats: 1 })).toMatchObject({ ok: true });
  });

  it("cannot be paid by card as well, and its buyer may give it up", async () => {
    const order = await place();
    const mine = { user: buyer(), companyOrderId: order.id, home: HOME };
    expect(await resumeCompanyPayment(payload, stripe, site(), mine)).toEqual({
      ok: false,
      reason: "notPayable",
    });
    expect(opened).not.toHaveBeenCalled();
    expect(await cancelCompanyOrder(payload, stripe, site(), buyer(1), order.id)).toEqual({
      ok: false,
      reason: "notFound",
    });
    expect(await cancelCompanyOrder(payload, stripe, site(), buyer(), order.id)).toEqual({
      ok: true,
    });
    expect(await seatStates(order)).toEqual(["released", "released"]);
    // Given up before its invoice was made: none is made, and no number is used.
    await runJobs();
    expect(await invoices()).toEqual([]);
    expect(await paymentOf(order)).toMatchObject({ status: "cancelled" });
  });

  it("two companies after the last seats, by card and by transfer: one gets them", async () => {
    for (let round = 0; round < 4; round += 1) {
      const session = await createSession({ capacity: 3 });
      const results = await Promise.all([
        start(session.id, { user: buyer(round), byCard: round % 2 === 0 }),
        start(session.id, { user: buyer(round + 1) }),
      ]);
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      expect(results.find(({ ok }) => !ok)).toMatchObject({
        reason: "notEnoughSeats",
        seatsLeft: 1,
      });
    }
  });

  it("the database refuses a transfer without its days, and a card with them", async () => {
    const { id } = await place();
    const update = (data: Partial<CompanyOrder>) =>
      payload.update({ collection: "company-orders", id, data, overrideAccess: true });
    await expect(update({ dueOn: null })).rejects.toThrow();
    await expect(update({ heldUntil: noonIn(1).toISOString() })).rejects.toThrow();
    await expect(update({ paymentMethod: "card" })).rejects.toThrow();
  });
});

describe("a manager records the money", () => {
  it("confirms the seats, notes the payment on the same invoice, and does what a card does", async () => {
    const order = await place();
    await runJobs();
    emails = [];
    expect(await record(order)).toEqual({ ok: true, status: "confirmed" });
    expect(await read(order.id)).toMatchObject({
      status: "confirmed",
      paidAt: noonIn(0).toISOString(),
      paymentRecordedBy: manager.id,
    });
    expect(await seatStates(order)).toEqual(["confirmed", "confirmed"]);
    expect(await paymentOf(order)).toMatchObject({ status: "paid" });
    expect(confirmed).toEqual([
      { companyOrderId: order.id, tenantId: tenantId.upwilling, sessionId: order.session },
    ]);
    await runJobs();
    const [invoice, ...others] = await invoices();
    expect(others).toEqual([]);
    expect(invoice).toMatchObject({ paidOn: noonIn(0).toISOString() });
    expect(emails).toHaveLength(1);
    expect(emails[0]?.subject).toContain("Votre commande est confirmée");
    // Nothing left for the daily check.
    await forgetJobs();
    expect(await checkInvoicesLater()).toBe(0);
  });

  it("before the invoice was made: one invoice, paid", async () => {
    const order = await place();
    await record(order);
    await runJobs();
    const made = await invoices();
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ dueOn: null, paidOn: noonIn(0).toISOString() });
    expect(await textOf(made[0] ?? { pdf: "" })).toContain("par virement bancaire");
  });

  it("refuses another amount, an impossible day, a card, an unknown order: nothing changes", async () => {
    const order = await place();
    const refused = (reason: string) => ({ ok: false, reason });
    for (const amountCents of [0, order.totalCents - 1, order.totalCents + 1]) {
      expect(await record(order, { amountCents })).toEqual(refused("amountDiffers"));
    }
    for (const days of [-1, 1]) {
      expect(await record(order, { receivedOn: addDays(today(), days) })).toEqual(
        refused("wrongDay"),
      );
    }
    const card = await place(undefined, { byCard: true });
    expect(await record(card)).toEqual(refused("notFound"));
    expect(await cancelAwaitedTransfer(payload, card.id, manager.id)).toEqual(refused("notFound"));
    expect(await record({ id: 999_999, totalCents: 1 })).toEqual(refused("notFound"));
    expect((await read(order.id)).status).toBe("pending_payment");
    expect((await read(card.id)).status).toBe("pending_payment");
    expect(confirmed).toEqual([]);
  });

  it("a double click counts once", async () => {
    const order = await place();
    const results = await Promise.all([record(order), record(order), record(order)]);
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results.filter(({ ok }) => !ok)).toEqual(
      Array(2).fill({ ok: false, reason: "alreadyPaid" }),
    );
    expect(confirmed).toHaveLength(1);
    expect(await notices()).toEqual(["confirmed"]);
  });

  it.each([
    [
      "the buyer gives up",
      "released",
      (order: CompanyOrder) => cancelCompanyOrder(payload, stripe, site(), buyer(), order.id),
    ],
    [
      "another manager cancels",
      "released",
      (order: CompanyOrder) => cancelAwaitedTransfer(payload, order.id, manager.id),
    ],
    [
      "the seats reach their deadline",
      "expired",
      () => expireOverdueReservations(payload, noonIn(38)).then(() => ({ ok: true })),
    ],
    [
      "the invoice is made",
      "released",
      (order: CompanyOrder) => settleCompanyInvoice(payload, order.id),
    ],
  ])(
    "at the same moment, %s: confirmed with its seats, or to refund without",
    async (_name, gone, other) => {
      for (let round = 0; round < 3; round += 1) {
        const order = await place();
        const [recorded] = await Promise.all([record(order), other(order)]);
        expect(recorded).toMatchObject({ ok: true });
        const { status } = await read(order.id);
        expect(["confirmed", "to_refund"]).toContain(status);
        expect(await seatStates(order)).toEqual(
          Array(2).fill(status === "confirmed" ? "confirmed" : gone),
        );
        expect(await paymentOf(order)).toMatchObject({ status: "paid" });
        await runJobs();
        const documents = (await invoices()).filter(
          ({ orderReference }) => orderReference === order.orderReference,
        );
        if (status === "confirmed") {
          expect(documents).toMatchObject([{ kind: "invoice", paidOn: noonIn(0).toISOString() }]);
        } else {
          expect(documents.map(({ kind }) => kind)).not.toEqual(["invoice"]);
        }
      }
    },
  );

  it("only a manager of the academy may, through the admin's addresses", async () => {
    const editor = await payload.create({
      collection: "users",
      data: {
        email: "redaction.virements@example.test",
        password: "synthetic-password-1",
        roles: ["staff"],
        tenants: [{ tenant: tenantId.upwilling, role: "editor" }],
        _verified: true,
      },
      overrideAccess: true,
    });
    const order = await place();
    const { endpoints } = payload.collections["company-orders"].config;
    const post = async (action: string, user: ActingUser | null, body: unknown, id = order.id) => {
      const endpoint =
        endpoints === false ? undefined : endpoints.find(({ path }) => path === `/:id/${action}`);
      if (endpoint === undefined) {
        throw new Error(`no address for ${action}`);
      }
      const req = await createLocalReq(user === null ? {} : { user }, payload);
      const response = await endpoint.handler(
        Object.assign(req, {
          user,
          routeParams: { id: String(id) },
          json: () => Promise.resolve(body),
        }),
      );
      return response.status;
    };
    const good = { amount: "900,00", receivedOn: today() };
    // The login ended while the page was open: asked to log in again, not told that the person has no right.
    expect(await post("transfer-received", null, good)).toBe(401);
    expect(await post("cancel-transfer", null, {})).toBe(401);
    for (const user of [
      buyer(),
      buyer(1),
      await findActingUser(payload, editor.email),
      await findActingUser(payload, SEED_STAFF.careerboost.email),
      await findActingUser(payload, SEED_TRAINER.email),
      await findActingUser(payload, SEED_PUBLIC.email),
    ]) {
      expect(await post("transfer-received", user, good)).toBe(403);
      expect(await post("cancel-transfer", user, {})).toBe(403);
    }
    for (const body of [
      null,
      {},
      { ...good, amount: "beaucoup" },
      { ...good, amount: 900 },
      { ...good, receivedOn: "2027-02-31" },
      { ...good, receivedOn: "hier" },
    ]) {
      expect(await post("transfer-received", manager, body)).toBe(400);
    }
    expect(await post("transfer-received", manager, { ...good, amount: "90" })).toBe(409);
    expect(await post("transfer-received", manager, good, 999_999)).toBe(404);
    expect((await read(order.id)).status).toBe("pending_payment");
    expect(await post("transfer-received", manager, good)).toBe(200);
    expect(await post("transfer-received", manager, good)).toBe(409);
    expect(await post("cancel-transfer", manager, {})).toBe(409);
    expect((await read(order.id)).status).toBe("confirmed");
    const second = await place();
    expect(await post("cancel-transfer", manager, {}, second.id)).toBe(200);
    expect((await read(second.id)).status).toBe("cancelled");
  });
});

describe("a transfer that does not come", () => {
  it("is asked for before and after its due day, once each, and the academy is told to look", async () => {
    const order = await place();
    await runJobs();
    await forgetJobs();
    emails = [];
    expect(await remindAwaitedTransfers(payload, noonIn(26))).toBe(0);
    // Two workers, or a restart the same day.
    const sent = await Promise.all([
      remindAwaitedTransfers(payload, noonIn(27)),
      remindAwaitedTransfers(payload, noonIn(27)),
    ]);
    expect(sent.toSorted()).toEqual([0, 1]);
    expect(await remindAwaitedTransfers(payload, noonIn(30))).toBe(0);
    expect(await remindAwaitedTransfers(payload, noonIn(31))).toBe(1);
    expect(await remindAwaitedTransfers(payload, noonIn(32))).toBe(0);
    expect(await notices()).toEqual(["transferDueSoon", "transferLate", "transferToCheck"]);
    await runJobs();
    // Jobs of one pass run side by side.
    const toAcademy = emails.findIndex(({ to }) => to === "contact@example.test");
    expect(emails.map(({ to }) => to).toSorted()).toEqual([
      buyer().email,
      buyer().email,
      "contact@example.test",
    ]);
    expect(textSent(toAcademy)).toContain(`n° ${String(order.id)}`);
    expect(textSent(toAcademy)).not.toContain("Société Exemple");
  });

  it("reminds nobody who paid, gave up, or pays by card", async () => {
    await record(await place());
    const given = await place();
    await cancelAwaitedTransfer(payload, given.id, manager.id);
    await place(undefined, { byCard: true });
    expect(await remindAwaitedTransfers(payload, noonIn(31))).toBe(0);
  });

  it("ends the order the day after: seats freed, invoice cancelled, nothing to refund", async () => {
    const session = await createSession({ capacity: 2 });
    const order = await place(session);
    await runJobs();
    // The last day, and the morning after it: a manager may still find the money on the account.
    await expireOverdueReservations(payload, new Date(noonIn(38).getTime() - 60_000));
    expect((await read(order.id)).status).toBe("pending_payment");
    expect(await start(session.id, { user: buyer(1), seats: 1 })).toMatchObject({
      reason: "notEnoughSeats",
    });
    emails = [];
    await expireOverdueReservations(payload, noonIn(38));
    expect((await read(order.id)).status).toBe("cancelled");
    expect(await seatStates(order)).toEqual(["expired", "expired"]);
    expect(await start(session.id, { user: buyer(1), byCard: true })).toMatchObject({ ok: true });
    await runJobs();
    const [, creditNote, ...others] = await invoices();
    expect(others).toEqual([]);
    expect(creditNote).toMatchObject({ kind: "credit_note", totalCents: 2 * PRICE });
    const text = await textOf(creditNote ?? { pdf: "" });
    expect(text).toContain("commande annulée avant son paiement");
    expect(text).not.toContain("À vous rembourser");
    expect(emails).toHaveLength(1);
    expect(textSent(0)).toContain("Vous n’avez rien à payer");
    expect(await paymentOf(order)).toMatchObject({ status: "cancelled" });

    // The money arrives after all: never ignored, and the invoice stays cancelled.
    const later = noonIn(40);
    expect(await record(order, { receivedOn: parisDay(later) }, later)).toEqual({
      ok: true,
      status: "to_refund",
    });
    await runJobs();
    expect(await invoices()).toHaveLength(2);
    expect(confirmed).toEqual([]);
    await forgetJobs();
    expect(await checkInvoicesLater()).toBe(0);
  });

  it("the session is brought forward: no seat waits for a payment once it has started", async () => {
    const session = await createSession();
    const order = await place(session);
    await payload.update({
      collection: "public-sessions",
      id: session.id,
      data: {
        startsAt: noonIn(3).toISOString(),
        endsAt: new Date(noonIn(3).getTime() + 3_600_000).toISOString(),
      },
      depth: 0,
      overrideAccess: true,
    });
    await expireOverdueReservations(payload, new Date(noonIn(3).getTime() - 60_000));
    expect((await read(order.id)).status).toBe("pending_payment");
    await expireOverdueReservations(payload, noonIn(3));
    expect((await read(order.id)).status).toBe("cancelled");
    expect(await seatStates(order)).toEqual(["expired", "expired"]);
  });

  it("the academy cancels the session: a credit note that refunds only what was received", async () => {
    const session = await createSession({ capacity: 4 });
    const waiting = await place(session);
    const paid = await place(session, { user: buyer(1) });
    await runJobs();
    await record(paid);
    await runJobs();
    await payload.update({
      collection: "public-sessions",
      id: session.id,
      data: { status: "cancelled" },
      depth: 0,
      overrideAccess: true,
    });
    await runJobs();
    const creditNotes = (await invoices()).filter(({ kind }) => kind === "credit_note");
    const about = async (order: CompanyOrder) =>
      textOf(
        creditNotes.find(({ orderReference }) => orderReference === order.orderReference) ?? {
          pdf: "",
        },
      );
    expect(await about(paid)).toContain("À vous rembourser");
    const unpaid = await about(waiting);
    expect(unpaid).toContain("session annulée par l’académie");
    expect(unpaid).not.toContain("À vous rembourser");
  });

  it("the daily check makes what a failed job left out", async () => {
    const waiting = await place();
    const over = await place();
    await runJobs();
    const paid = await place(undefined, { user: buyer(1) });
    await runJobs();
    await record(paid);
    await cancelAwaitedTransfer(payload, over.id, manager.id);
    const late = await place(undefined, { user: buyer(2) });
    await forgetJobs();
    // `waiting` has all it needs.
    expect(await checkInvoicesLater()).toBe(3);
    await runJobs();
    const made = await invoices();
    const kindsOf = ({ orderReference }: CompanyOrder) =>
      made.filter((one) => one.orderReference === orderReference).map(({ kind }) => kind);
    expect([waiting, over, paid, late].map(kindsOf)).toEqual([
      ["invoice"],
      ["invoice", "credit_note"],
      ["invoice"],
      ["invoice"],
    ]);
    expect(await paymentOf(over)).toMatchObject({ status: "cancelled" });
  });

  it("erases the company thirty days after the end, never while the transfer is awaited", async () => {
    const order = await place(undefined, { purchaseOrderNumber: "BC-1" });
    await runJobs();
    expect(await eraseUnpaidCompanyOrders(payload, noonIn(35))).toBe(0);
    await cancelAwaitedTransfer(payload, order.id, manager.id);
    await runJobs();
    expect(await eraseUnpaidCompanyOrders(payload, noonIn(29))).toBe(0);
    expect(await eraseUnpaidCompanyOrders(payload, noonIn(32))).toBe(1);
    expect(await read(order.id)).toMatchObject({ companyName: null, purchaseOrderNumber: null });
    // Accounting documents are kept.
    expect((await invoices()).map(({ customerName }) => customerName)).toEqual([
      "Société Exemple",
      "Société Exemple",
    ]);
  });
});

describe("the form", () => {
  const post = (session: number, changes: Record<string, string> = {}) => {
    const formData = new FormData();
    for (const [name, value] of Object.entries({
      companyName: "Société Exemple",
      siren: "123456782",
      billingAddress: "2 rue de l’Exemple",
      contactName: "Prénom Exemple",
      onBehalfOfCompany: "on",
      session: String(session),
      unitPriceCents: String(PRICE),
      participantName: "Personne 0",
      participantEmail: "personne-0@example.test",
      paymentMethod: "transfer",
      purchaseOrderNumber: "BC-7",
      ...changes,
    })) {
      formData.set(name, value);
    }
    return startCompanyOrderAction({ status: "idle" }, formData);
  };
  const orders = async () => (await payload.find({ collection: "company-orders", ...all })).docs;

  it("goes to the order's page, without a payment page", async () => {
    const session = await createSession();
    await expect(post(session.id)).rejects.toMatchObject({
      digest: expect.stringMatching(/\/compte\/commandes\/\d+;/) as string,
    });
    expect(await orders()).toMatchObject([
      { paymentMethod: "transfer", purchaseOrderNumber: "BC-7" },
    ]);
  });

  it("refuses a transfer until somebody opens it, whatever the browser sends", async () => {
    const session = await createSession();
    for (const bankTransfers of [null, false]) {
      await setSwitches({ companyOrders: true, bankTransfers });
      expect(await post(session.id)).toMatchObject({
        status: "error",
        message: expect.stringContaining("virement") as string,
        payment: { method: "transfer", purchaseOrderNumber: "BC-7" },
      });
    }
    await setSwitches({ companyOrders: false, bankTransfers: true });
    expect(await post(session.id)).toMatchObject({ status: "error" });
    expect(await orders()).toEqual([]);
  });

  it("points at a purchase order number that is too long", async () => {
    const session = await createSession();
    expect(await post(session.id, { purchaseOrderNumber: "x".repeat(51) })).toMatchObject({
      status: "error",
      errors: { purchaseOrderNumber: expect.any(String) as string },
    });
    expect(await orders()).toEqual([]);
  });
});

it("the account number is checked before it is saved, and only super admins enter it", async () => {
  await payload.db.deleteMany({ collection: "commerce-settings", where: { id: { exists: true } } });
  await expect(setBank({ iban: `${BANK.iban.slice(0, -1)}1` })).rejects.toThrow();
  const { id } = await setBank();
  await expect(
    payload.update({
      collection: "commerce-settings",
      id,
      data: { iban: null },
      user: manager,
      overrideAccess: false,
    }),
  ).rejects.toMatchObject({ status: 403 });
  const { rows } = await (
    payload.db as unknown as {
      drizzle: { execute: (q: unknown) => Promise<{ rows: { iban: string }[] }> };
    }
  ).drizzle.execute(sql`SELECT "iban" FROM "commerce_settings"`);
  expect(rows).toEqual([{ iban: BANK.iban }]);
});
