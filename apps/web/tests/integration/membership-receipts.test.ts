import { sql } from "@payloadcms/db-postgres";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { getPayload, type Payload, type SendEmailOptions } from "payload";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { processStripeEvent } from "../../src/modules/commerce/jobs/process-stripe-event";
import { checkPaymentSwitch } from "../../src/modules/core/legal-details";
import { getLogger } from "../../src/lib/logger";
import { startDonation } from "../../src/modules/membership/services/donate";
import { applyOrderToDonation } from "../../src/modules/membership/services/donation-order-changes";
import { eraseUnpaidDonors } from "../../src/modules/membership/services/unpaid-donors";
import { exportMemberships } from "../../src/modules/membership/services/data-requests";
import { startMembership } from "../../src/modules/membership/services/join";
import { applyOrderToMembership } from "../../src/modules/membership/services/order-changes";
import { findMembershipOverview } from "../../src/modules/membership/services/overview";
import { issueReceipt, queueMissingReceipts } from "../../src/modules/membership/services/receipts";
import config from "../../src/payload.config";
import type * as ReceiptPdf from "../../src/modules/membership/receipts/receipt-pdf";
import type { Donation, Membership, Receipt } from "../../src/payload-types";
import { type ActingUser, findActingUser, loadSiteIds, type Site } from "./support";

// Receipts (Task 5.5 PR B, ADR-030) against a real database. Stripe is a stand-in here: paying is covered by
// membership.test.ts, and these tests start where a payment is confirmed.
const request = { host: "careerboost.localhost:3000" };
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host })),
}));
const acting = vi.hoisted((): { user: unknown } => ({ user: null }));
vi.mock("../../src/modules/core/accounts/session", () => ({
  currentUser: () => Promise.resolve(acting.user),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
const drawing = vi.hoisted(() => ({ fails: false }));
vi.mock("../../src/modules/membership/receipts/receipt-pdf", async (original) => {
  const real = await original<typeof ReceiptPdf>();
  return {
    renderReceiptPdf: (...args: Parameters<typeof real.renderReceiptPdf>) =>
      drawing.fails ? Promise.reject(new Error("no font")) : real.renderReceiptPdf(...args),
  };
});

const { GET } = await import("../../src/app/(frontend)/compte/adhesion/recu/[id]/route");

const DAY_MS = 86_400_000;
const LEGAL = {
  entityName: "Association Exemple",
  legalForm: "Association loi 1901",
  address: "1 rue de l’Exemple\n00000 Exempleville",
  registration: "RNA W000000000",
};

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
const staff = {} as Record<"admin" | "manager" | "editor" | "academy" | "trainer", ActingUser>;
let planId: number;
let member: ActingUser;
let counter = 0;
let emails: SendEmailOptions[];
let sendEmail: (message: SendEmailOptions) => Promise<unknown>;

const stripe = {
  checkout: {
    sessions: {
      create: () => {
        const id = `cs_sim_${String(++counter)}`;
        return Promise.resolve({ id, url: `http://pay.localhost/${id}` });
      },
      expire: () => Promise.reject(new Error("stripe is down")),
      retrieve: () => Promise.reject(new Error("stripe is down")),
    },
  },
} as unknown as Stripe;

async function newMember(): Promise<ActingUser> {
  const email = `recu-${String(++counter)}@example.test`;
  await payload.create({
    collection: "users",
    data: { email, password: "synthetic-password-1", name: "Éléonore Exemple", _verified: true },
    overrideAccess: true,
  });
  return findActingUser(payload, email);
}

const start = (user = member, name = "Éléonore Exemple", deployEnv?: "production") =>
  startMembership(
    payload,
    stripe,
    { tenant: "careerboost", tenantId: tenantId.careerboost },
    { user, planId, name, successUrl: "http://x.localhost/a", cancelUrl: "http://x.localhost/b" },
    new Date(),
    deployEnv,
  );

async function membershipsOf(user: ActingUser): Promise<Membership[]> {
  const { docs } = await payload.find({
    collection: "memberships",
    where: { member: { equals: user.id } },
    sort: "id",
    depth: 0,
    overrideAccess: true,
  });
  return docs;
}

/** What a receipt can be for. */
type Sold = Pick<Membership | Donation, "orderReference" | "amountCents">;

/** Confirms a payment (or its end), as the webhook and its job do. */
async function confirm(
  sold: Sold,
  [type, paymentStatus]: readonly [string, string] = ["completed", "paid"],
): Promise<void> {
  const event = await payload.create({
    collection: "stripe-events",
    data: {
      tenant: tenantId.careerboost,
      eventId: `evt_receipt_${String(++counter)}`,
      type: `checkout.session.${type}`,
      sessionId: "cs_sim",
      orderReference: sold.orderReference,
      paymentStatus,
      amountCents: sold.amountCents,
      currency: "eur",
    },
    overrideAccess: true,
  });
  await processStripeEvent(payload, event.id, [applyOrderToMembership, applyOrderToDonation]);
}

/** A paid membership whose receipt is still to be made. */
async function paid(user = member): Promise<Membership> {
  expect(await start(user)).toMatchObject({ ok: true });
  const pending = (await membershipsOf(user)).at(-1);
  if (pending === undefined) {
    throw new Error("no membership");
  }
  await confirm(pending);
  return payload.findByID({
    collection: "memberships",
    id: pending.id,
    depth: 0,
    overrideAccess: true,
  });
}

const DONOR = "donateur@example.test";
/** A donation waiting for its payment. */
async function givenBy(name = "Prénom Donateur"): Promise<Donation> {
  await startDonation(
    payload,
    stripe,
    { tenant: "careerboost", tenantId: tenantId.careerboost },
    { name, email: DONOR, amountCents: 3_700 },
    { successUrl: "http://x.localhost/a", cancelUrl: "http://x.localhost/b" },
  );
  const { docs } = await payload.find({
    collection: "donations",
    sort: "-id",
    depth: 0,
    limit: 1,
    overrideAccess: true,
  });
  if (docs[0] === undefined) {
    throw new Error("no donation");
  }
  return docs[0];
}

async function receipts(): Promise<Receipt[]> {
  const { docs } = await payload.find({
    collection: "receipts",
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
    showHiddenFields: true,
  });
  return docs;
}
async function orderIdOf({ orderReference }: Pick<Sold, "orderReference">): Promise<number> {
  const { docs } = await payload.find({
    collection: "orders",
    where: { reference: { equals: orderReference } },
    depth: 0,
    overrideAccess: true,
  });
  return docs[0]?.id ?? 0;
}
const issue = async (membership: Sold, now?: Date) =>
  issueReceipt(payload, await orderIdOf(membership), now);
async function receiptOf(membership: Sold): Promise<Receipt> {
  const orderId = await orderIdOf(membership);
  const found = (await receipts()).find((doc) => doc.order === orderId);
  if (found === undefined) {
    throw new Error("no receipt");
  }
  return found;
}
const runJobs = async () => {
  // The receipt first, then the email it queued.
  await payload.jobs.run({ limit: 50 });
  await payload.jobs.run({ limit: 50 });
};
const jobs = async () => {
  const { docs } = await payload.find({
    collection: "payload-jobs",
    where: { taskSlug: { in: ["issueReceipt", "receiptEmail", "refundNotice"] } },
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs.map(({ taskSlug, input }) => ({ taskSlug, input }));
};
/** What the daily step queues for one membership: the others of the file have lost their receipts to the clean-up. */
const missing = async (membership: Sold, now: Date) => {
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  await queueMissingReceipts(payload, now);
  const orderId = await orderIdOf(membership);
  const receiptId = (await receipts()).find(({ order }) => order === orderId)?.id;
  return (await jobs()).filter(({ input }) => {
    const ids = input as { orderId?: number; receiptId?: number };
    return ids.orderId === orderId || (receiptId !== undefined && ids.receiptId === receiptId);
  });
};
const execute = (query: ReturnType<typeof sql>) =>
  (
    payload.db as unknown as { drizzle: { execute: (q: unknown) => Promise<unknown> } }
  ).drizzle.execute(query);

async function textOf(receipt: Receipt): Promise<string> {
  const pdf = await getDocument({ data: new Uint8Array(Buffer.from(receipt.pdf, "base64")) })
    .promise;
  const { items } = await (await pdf.getPage(1)).getTextContent();
  return items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ")
    .replace(/\s+/gu, " ");
}

const setLegal = (legal: Partial<Record<keyof typeof LEGAL, string | null>>) =>
  payload.update({
    collection: "site-settings",
    id: settingsId.careerboost,
    data: { legal },
    overrideAccess: true,
  });

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  await payload.create({
    collection: "users",
    data: {
      email: "responsable@example.test",
      password: "synthetic-password-1",
      roles: ["staff"],
      tenants: [{ tenant: tenantId.careerboost, role: "manager" }],
      _verified: true,
    },
    overrideAccess: true,
  });
  staff.admin = await findActingUser(payload, SEED_ADMIN.email);
  staff.manager = await findActingUser(payload, "responsable@example.test");
  staff.editor = await findActingUser(payload, SEED_STAFF.careerboost.email);
  staff.academy = await findActingUser(payload, SEED_STAFF.upwilling.email);
  staff.trainer = await findActingUser(payload, SEED_TRAINER.email);
  const plans = await payload.find({
    collection: "membership-plans",
    sort: "position",
    limit: 1,
    overrideAccess: true,
  });
  planId = plans.docs[0]?.id ?? 0;
}, 120_000);

beforeEach(async () => {
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  await payload.delete({ collection: "receipts", where: {}, overrideAccess: true });
  drawing.fails = false;
  request.host = "careerboost.localhost:3000";
  emails = [];
  sendEmail = (message) => {
    emails.push(message);
    return Promise.resolve();
  };
  vi.spyOn(payload, "sendEmail").mockImplementation((message) => sendEmail(message));
  await setLegal(LEGAL);
  member = await newMember();
});

afterAll(async () => {
  await payload.destroy();
});

describe("issuing", () => {
  it("a paid membership gives one numbered receipt, emailed with its PDF", async () => {
    const membership = await paid();
    expect(await receipts()).toEqual([]);
    await runJobs();
    const receipt = await receiptOf(membership);
    expect(receipt.number).toMatch(/^CB-\d{4}-0001$/);
    expect(receipt.emailedAt).toBeTruthy();
    const text = await textOf(receipt);
    for (const part of [
      "Association Exemple",
      "1 rue de l’Exemple, 00000 Exempleville",
      "RNA W000000000",
      receipt.number,
      "Éléonore Exemple",
      "10 €",
      membership.orderReference,
      "Ce n’est pas un reçu fiscal",
    ]) {
      expect(text).toContain(part);
    }
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({
      to: member.email,
      attachments: [
        {
          filename: `recu-${receipt.number}.pdf`,
          content: Buffer.from(receipt.pdf, "base64"),
          contentType: "application/pdf",
        },
      ],
    });
    expect(emails[0]?.text).toContain("/compte/adhesion");
  });

  it("jobs hold numbers only", async () => {
    const membership = await paid();
    expect(await jobs()).toEqual([
      { taskSlug: "issueReceipt", input: { orderId: await orderIdOf(membership) } },
    ]);
    await payload.jobs.run({ limit: 50 });
    expect(await jobs()).toContainEqual({
      taskSlug: "receiptEmail",
      input: { receiptId: (await receiptOf(membership)).id },
    });
  });

  it("running twice, or at the same moment, gives one receipt", async () => {
    const membership = await paid();
    const issued = await Promise.all([issue(membership), issue(membership)]);
    expect(issued.filter(Boolean)).toHaveLength(1);
    expect(await issue(membership)).toBe(false);
    expect(await receipts()).toHaveLength(1);
  });

  it("more at the same moment than database connections: neither gap nor double", async () => {
    const paidOnes: Membership[] = [];
    for (let index = 0; index < 12; index += 1) {
      paidOnes.push(await paid(await newMember()));
    }
    await Promise.all(paidOnes.map((membership) => issue(membership)));
    const sequences = (await receipts()).map(({ sequence }) => sequence);
    expect(sequences.toSorted((a, b) => a - b)).toEqual(paidOnes.map((_, index) => index + 1));
  }, 90_000);

  it("the database itself refuses a second receipt for an order, and a number used twice", async () => {
    const membership = await paid();
    await issue(membership);
    const copy = (columns: ReturnType<typeof sql>) =>
      execute(sql`INSERT INTO "receipts"
        ("tenant_id", "number", "kind", "payer_name", "issued_at", "order_id", "year", "sequence", "content", "pdf")
        SELECT ${columns}, "content", "pdf" FROM "receipts"`);
    await expect(
      copy(sql`"tenant_id", 'X-1', "kind", "payer_name", "issued_at", "order_id", "year", 99`),
    ).rejects.toMatchObject({ cause: { constraint: "receipts_order_idx" } });
    const other = await orderIdOf(await paid(await newMember()));
    await expect(
      copy(
        sql`"tenant_id", 'X-2', "kind", "payer_name", "issued_at", ${other}::int, "year", "sequence"`,
      ),
    ).rejects.toMatchObject({ cause: { constraint: "receipts_tenant_year_sequence_idx" } });
  });

  it("a failure gives its number back", async () => {
    const first = await paid();
    const second = await paid(await newMember());
    drawing.fails = true;
    await expect(issue(first)).rejects.toThrow("no font");
    expect(await receipts()).toEqual([]);
    drawing.fails = false;
    await issue(second);
    await issue(first);
    expect((await receiptOf(second)).sequence).toBe(1);
    expect((await receiptOf(first)).sequence).toBe(2);
  });

  it("numbers start again with the year in Paris", async () => {
    const people = [await paid(), await paid(await newMember()), await paid(await newMember())];
    const moments = ["2026-12-31T22:59:00Z", "2026-12-31T23:01:00Z", "2027-01-05T10:00:00Z"];
    for (const [index, membership] of people.entries()) {
      await issue(membership, new Date(moments[index] ?? ""));
    }
    expect((await receipts()).map(({ number }) => number)).toEqual([
      "CB-2026-0001",
      "CB-2027-0001",
      "CB-2027-0002",
    ]);
  });

  it("nothing entered or changed later alters it", async () => {
    const membership = await paid();
    await issue(membership);
    const before = await receiptOf(membership);
    await setLegal({ entityName: "Autre nom", address: "Ailleurs" });
    await payload.update({
      collection: "users",
      id: member.id,
      data: { name: "Autre personne" },
      overrideAccess: true,
    });
    await payload.update({
      collection: "membership-plans",
      id: planId,
      data: { description: "Autre texte" },
      overrideAccess: true,
    });
    await issue(membership);
    expect(await receiptOf(membership)).toEqual(before);
  });

  it("shows an empty legal detail as a placeholder", async () => {
    await setLegal({ ...LEGAL, address: null });
    const membership = await paid();
    await issue(membership);
    expect(await textOf(await receiptOf(membership))).toContain("[À compléter : adresse du siège]");
  });
});

describe("the email", () => {
  it("a refused email is tried again with the same receipt", async () => {
    const membership = await paid();
    const works = sendEmail;
    sendEmail = () => Promise.reject(new Error("smtp is down"));
    await runJobs();
    const receipt = await receiptOf(membership);
    expect(receipt.emailedAt).toBeFalsy();
    sendEmail = works;
    // The next attempt is planned for later: now, for the test.
    await execute(sql`UPDATE "payload_jobs" SET "wait_until" = NULL`);
    await runJobs();
    expect(emails).toHaveLength(1);
    expect(await receipts()).toHaveLength(1);
    expect((await receiptOf(membership)).number).toBe(receipt.number);
  });

  it("queued twice, it leaves once", async () => {
    const membership = await paid();
    await issue(membership);
    const { id } = await receiptOf(membership);
    for (let index = 0; index < 3; index += 1) {
      await payload.jobs.queue({
        task: "receiptEmail",
        input: { receiptId: id },
      });
    }
    await runJobs();
    expect(emails).toHaveLength(1);
  });
});

describe("many at once", () => {
  it("more emails than database connections: all leave", async () => {
    const membership = await paid();
    await issue(membership);
    const { content, pdf, year } = await receiptOf(membership);
    await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
    for (let index = 2; index <= 13; index += 1) {
      const other = await payload.create({
        collection: "orders",
        data: {
          tenant: tenantId.careerboost,
          reference: `CB-MANY-${String(index)}`,
          status: "paid",
          items: [{ label: "Adhésion", quantity: 1, unitPriceCents: 1000 }],
          totalCents: 1000,
          currency: "eur",
          customerEmail: member.email,
        },
        overrideAccess: true,
      });
      const { id: receiptId } = await payload.create({
        collection: "receipts",
        data: {
          tenant: tenantId.careerboost,
          number: `CB-MANY-${String(index)}`,
          year,
          sequence: index,
          kind: "membership",
          order: other.id,
          payerName: "Éléonore Exemple",
          issuedAt: new Date().toISOString(),
          content,
          pdf,
        },
        overrideAccess: true,
      });
      await payload.jobs.queue({ task: "receiptEmail", input: { receiptId } });
    }
    await payload.jobs.run({ limit: 50 });
    expect(emails).toHaveLength(12);
  });
});

describe("a payment to refund", () => {
  it("gives no receipt; the payer is told once", async () => {
    // Two pages open, because Stripe did not answer when the first one was to be closed.
    await start();
    await start(member, "Éléonore Autrement");
    const [first, second] = await membershipsOf(member);
    if (first === undefined || second === undefined) {
      throw new Error("two memberships expected");
    }
    await confirm(second);
    await confirm(first);
    await runJobs();
    expect((await receipts()).map(({ order }) => order)).toEqual([await orderIdOf(second)]);
    const refund = emails.filter(({ subject }) => subject?.includes("à rembourser"));
    expect(refund).toHaveLength(1);
    expect(refund[0]?.to).toBe(member.email);
    expect(refund[0]?.text).toContain(first.orderReference);
    expect(refund[0]?.attachments).toBeUndefined();
    // Not even if somebody asks for one, and the daily step leaves it out.
    expect(await issue(first)).toBe(false);
    expect(await missing(first, new Date(Date.now() + 2 * DAY_MS))).toEqual([]);
  });
});

describe("the daily step", () => {
  const tomorrow = () => new Date(Date.now() + DAY_MS);

  it("queues a missing receipt again, but not one that was just paid", async () => {
    const membership = await paid();
    expect(await missing(membership, new Date())).toEqual([]);
    expect(await missing(membership, tomorrow())).toMatchObject([{ taskSlug: "issueReceipt" }]);
  });

  it("queues an email that never left, for a week; never one that did", async () => {
    const membership = await paid();
    await issue(membership);
    expect(await missing(membership, tomorrow())).toMatchObject([{ taskSlug: "receiptEmail" }]);
    expect(await missing(membership, new Date(Date.now() + 8 * DAY_MS))).toEqual([]);
    const [job] = await missing(membership, tomorrow());
    await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
    await payload.jobs.queue({
      task: "receiptEmail",
      input: job?.input as { receiptId: number },
    });
    await runJobs();
    expect(emails).toHaveLength(1);
    expect(await missing(membership, tomorrow())).toEqual([]);
  });
});

const download = async (user: ActingUser | null, id: number | string) => {
  acting.user = user;
  return GET(new Request("http://careerboost.localhost:3000/x"), {
    params: Promise.resolve({ id: String(id) }),
  });
};

describe("a donation's receipt", () => {
  const tomorrow = () => new Date(Date.now() + DAY_MS);
  /** Paid after thirty days without news, once the donor's name and address were erased. */
  async function paidAfterErasing(): Promise<Donation> {
    const donation = await givenBy();
    await confirm(donation, ["expired", "unpaid"]);
    expect(await eraseUnpaidDonors(payload, new Date(Date.now() + 31 * DAY_MS))).toBeGreaterThan(0);
    await confirm(donation);
    return donation;
  }

  it("is numbered and emailed once, even when Stripe says « paid » twice", async () => {
    const donation = await givenBy();
    await confirm(donation);
    await confirm(donation);
    await runJobs();
    expect(await receipts()).toHaveLength(1);
    const receipt = await receiptOf(donation);
    expect(receipt).toMatchObject({ kind: "donation", account: null });
    expect(receipt.number).toMatch(/^CB-\d{4}-0001$/);
    expect(receipt.emailedAt).toBeTruthy();
    const text = await textOf(receipt);
    for (const part of [
      "Association Exemple",
      receipt.number,
      "Prénom Donateur",
      "Don à l’association",
      "37 €",
      donation.orderReference,
      "Ce n’est pas un reçu fiscal",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/adhésion « |période|déduct|réduction/i);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({
      to: DONOR,
      attachments: [
        { filename: `recu-${receipt.number}.pdf`, content: Buffer.from(receipt.pdf, "base64") },
      ],
    });
    // Donors have no account: nothing to follow, nothing to promise.
    for (const body of [emails[0]?.text, emails[0]?.html]) {
      expect(body).toContain("Merci pour votre don");
      expect(body).not.toMatch(/\/compte|votre compte|adhésion/);
    }
  });

  it("shares the numbers of the memberships", async () => {
    const donation = await givenBy();
    await confirm(donation);
    const membership = await paid();
    await Promise.all([issue(donation), issue(membership)]);
    const issued = await receipts();
    expect(issued.map(({ sequence }) => sequence).toSorted((a, b) => a - b)).toEqual([1, 2]);
    expect(issued.map(({ kind }) => kind).toSorted()).toEqual(["donation", "membership"]);
  });

  it("does not exist before the payment, nor for one refused or abandoned", async () => {
    const donation = await givenBy();
    expect(await issue(donation)).toBe(false);
    await confirm(donation, ["completed", "unpaid"]);
    expect(await issue(donation)).toBe(false);
    await confirm(donation, ["async_payment_failed", "unpaid"]);
    expect(await issue(donation)).toBe(false);
    expect(await missing(donation, tomorrow())).toEqual([]);
    expect(await receipts()).toEqual([]);
  });

  it("without a name any more: « Donateur non identifié », no email, and nobody looks for one again", async () => {
    const donation = await paidAfterErasing();
    const warn = vi.spyOn(getLogger(), "warn");
    await runJobs();
    expect(warn.mock.calls.map(([fields]) => fields)).toContainEqual({
      operation: "receipt.issue",
      orderReference: donation.orderReference,
    });
    warn.mockRestore();
    const receipt = await receiptOf(donation);
    expect(receipt).toMatchObject({ payerName: "Donateur non identifié", emailedAt: null });
    expect(await textOf(receipt)).toContain("Donateur non identifié");
    expect(emails).toEqual([]);
    expect(await missing(donation, tomorrow())).toEqual([]);
  });

  it("one paid before receipts existed gets it from the daily step, once", async () => {
    const donation = await givenBy();
    await confirm(donation);
    expect(await missing(donation, new Date())).toEqual([]);
    const [job, ...others] = await missing(donation, tomorrow());
    expect(job).toMatchObject({ taskSlug: "issueReceipt" });
    expect(others).toEqual([]);
    await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
    await issue(donation);
    await runJobs();
    expect(emails).toHaveLength(1);
    expect(await missing(donation, tomorrow())).toEqual([]);
  });

  it("can be downloaded by the association's managers only, not by an account with the donor's address", async () => {
    const donation = await givenBy();
    await confirm(donation);
    await issue(donation);
    const receipt = await receiptOf(donation);
    await payload.create({
      collection: "users",
      data: { email: DONOR, password: "synthetic-password-1", _verified: true },
      overrideAccess: true,
    });
    const donor = await findActingUser(payload, DONOR);
    for (const user of [staff.manager, staff.admin]) {
      expect((await download(user, receipt.id)).status).toBe(200);
    }
    for (const user of [null, donor, member, staff.editor, staff.academy, staff.trainer]) {
      expect((await download(user, receipt.id)).status).toBe(404);
    }
  });
});

describe("downloading", () => {
  it("the member, the association's managers and super admins; 404 for anybody and anything else", async () => {
    const membership = await paid();
    await issue(membership);
    const receipt = await receiptOf(membership);
    for (const user of [member, staff.manager, staff.admin]) {
      const response = await download(user, receipt.id);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(Buffer.from(await response.arrayBuffer()).toString("base64")).toBe(receipt.pdf);
    }
    const refusals: Response[] = [];
    for (const user of [null, await newMember(), staff.editor, staff.academy, staff.trainer]) {
      refusals.push(await download(user, receipt.id));
    }
    for (const id of [999_999, "0", "1 OR 1", "99999999999"]) {
      refusals.push(await download(member, id));
    }
    for (const response of refusals) {
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("");
      expect([...response.headers]).toEqual([["cache-control", "private, no-store"]]);
    }
  });

  it("does not exist on the academy's site", async () => {
    const membership = await paid();
    await issue(membership);
    request.host = "upwilling.localhost:3000";
    await expect(download(member, (await receiptOf(membership)).id)).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });
  });

  it("the API never gives the file, and nobody writes a receipt", async () => {
    const membership = await paid();
    await issue(membership);
    const { id } = await receiptOf(membership);
    for (const user of [member, staff.manager, staff.admin]) {
      const as = { collection: "receipts", user, overrideAccess: false } as const;
      const seen = await payload.find({ ...as, where: { id: { equals: id } }, depth: 0 });
      expect(seen.docs).toHaveLength(1);
      expect(seen.docs[0]).not.toHaveProperty("pdf");
      await expect(payload.update({ ...as, id, data: { number: "CB-1" } })).rejects.toThrow();
      await expect(payload.delete({ ...as, id })).rejects.toThrow();
    }
  });

  it("the account lists its receipt; the export gives its number", async () => {
    const membership = await paid();
    await issue(membership);
    const { id, number } = await receiptOf(membership);
    const overview = await findMembershipOverview(payload, tenantId.careerboost, member);
    expect(overview.memberships[0]?.receipt).toEqual({ id, number });
    const exported = await exportMemberships(payload, tenantId.careerboost, member.id);
    expect(exported[0]?.receiptNumber).toBe(number);
    // Somebody without any membership.
    const other = await findMembershipOverview(payload, tenantId.careerboost, await newMember());
    expect(other.memberships).toEqual([]);
  });
});

describe("in production, while the association's details are missing", () => {
  it("no payment opens; one already made is recorded", async () => {
    await start();
    await setLegal({ ...LEGAL, registration: "  " });
    const other = await newMember();
    expect(await start(other, "Autre Exemple", "production")).toEqual({
      ok: false,
      reason: "notReady",
    });
    expect(await membershipsOf(other)).toEqual([]);
    const [membership] = await membershipsOf(member);
    if (membership === undefined) {
      throw new Error("a membership was expected");
    }
    await confirm(membership);
    expect((await membershipsOf(member)).map(({ status }) => status)).toEqual(["active"]);
  });

  it("the switch says what to fill in", () => {
    const check = (isOn: boolean, legal: Partial<typeof LEGAL>, deployEnv = "production") =>
      checkPaymentSwitch("les adhésions", isOn, legal, deployEnv);
    expect(check(true, { entityName: "Association Exemple" })).toContain(
      "adresse du siège, immatriculation",
    );
    expect(check(true, LEGAL)).toBe(true);
    expect(check(false, {})).toBe(true);
    expect(check(true, {}, "recette")).toBe(true);
  });
});
