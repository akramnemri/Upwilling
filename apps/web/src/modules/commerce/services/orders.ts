import { sql } from "@payloadcms/db-postgres";
import type { Payload, PayloadRequest } from "payload";
import { z } from "zod";

import { AppError } from "../../../lib/errors";
import type { Order, User } from "../../../payload-types";
import { isSuperAdmin, siteIdsWithRole } from "../../core";
import { transactionSql, inTransaction } from "./transaction";

/** Longest payment term between businesses, from the invoice date. To confirm with the accountant. */
export const MAX_PAYMENT_TERMS_DAYS = 60;

const siren = z.string().regex(/^\d{9}$/);

const orderSchema = z
  .object({
    reference: z.string().min(8).max(100),
    method: z.enum(["card", "bank_transfer", "purchase_order"]),
    // From the server's catalogue, never from the browser. The catalogue is another module (Task 6.1).
    session: z.object({
      ref: z.string().min(1),
      label: z.string().min(1),
      unitPriceCents: z.number().int().positive(),
    }),
    customer: z.object({
      name: z.string().min(1),
      email: z.email(),
      address: z.string().min(1),
      siren: siren.optional(),
      vatNumber: z.string().min(1).max(20).optional(),
    }),
    participants: z
      .array(z.object({ name: z.string().min(1), email: z.email() }))
      .min(1)
      .max(50),
    purchaseOrderNumber: z.string().min(1).max(50).optional(),
    paymentTermsDays: z.number().int().min(0).max(MAX_PAYMENT_TERMS_DAYS).optional(),
  })
  .superRefine((order, ctx) => {
    const emails = order.participants.map(({ email }) => email.toLowerCase());
    if (new Set(emails).size !== emails.length) {
      ctx.addIssue({ code: "custom", path: ["participants"], message: "duplicate participant" });
    }
    if (
      order.method === "purchase_order" &&
      (order.purchaseOrderNumber === undefined ||
        order.paymentTermsDays === undefined ||
        order.customer.siren === undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["purchaseOrderNumber"],
        message: "a purchase order needs its number, payment terms and the company's SIREN",
      });
    }
  });
export type NewOrder = z.input<typeof orderSchema>;

/**
 * Creates an order; the total is computed here. System write (`overrideAccess`): customers have no write access to
 * orders, and `tenantId` comes from the request's host through the caller. The same reference gives the same order.
 */
export async function placeOrder(
  payload: Payload,
  tenantId: number,
  input: NewOrder,
): Promise<Order> {
  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("BAD_REQUEST", "Commande invalide.", { status: 400, cause: parsed.error });
  }
  const { session, customer, participants, ...order } = parsed.data;
  try {
    return await payload.create({
      collection: "orders",
      depth: 0,
      overrideAccess: true,
      data: {
        ...order,
        tenant: tenantId,
        status: "awaiting_payment",
        sessionRef: session.ref,
        sessionLabel: session.label,
        unitPriceCents: session.unitPriceCents,
        totalCents: session.unitPriceCents * participants.length,
        currency: "eur",
        customerName: customer.name,
        customerEmail: customer.email,
        customerAddress: customer.address,
        customerSiren: customer.siren ?? null,
        customerVatNumber: customer.vatNumber ?? null,
        purchaseOrderNumber: order.purchaseOrderNumber ?? null,
        paymentTermsDays: order.paymentTermsDays ?? null,
        participants: participants.map(({ name, email }) => ({ name, email: email.toLowerCase() })),
      },
    });
  } catch (error) {
    // The unique reference refused a second submission: return the order the first one created.
    const existing = await findOrder(payload, tenantId, parsed.data.reference);
    if (existing !== null) {
      return existing;
    }
    throw error;
  }
}

export async function findOrder(
  payload: Payload,
  tenantId: number,
  reference: string,
  req?: PayloadRequest,
): Promise<Order | null> {
  const { docs } = await payload.find({
    collection: "orders",
    where: { and: [{ tenant: { equals: tenantId } }, { reference: { equals: reference } }] },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    ...(req === undefined ? {} : { req }),
  });
  return docs[0] ?? null;
}

/** Reads an order of this site and holds it until the transaction ends, so two changes cannot interleave. */
export async function lockOrder(
  req: PayloadRequest,
  tenantId: number,
  reference: string,
): Promise<Order> {
  await transactionSql(
    req,
    sql`SELECT 1 FROM "orders" WHERE "tenant_id" = ${tenantId} AND "reference" = ${reference} FOR UPDATE`,
  );
  const order = await findOrder(req.payload, tenantId, reference, req);
  if (order === null) {
    throw new AppError("NOT_FOUND", "Commande introuvable.", { status: 404 });
  }
  return order;
}

/** Gives each participant their place, once. The caller holds the order's lock. */
export async function enrollParticipants(
  req: PayloadRequest,
  tenantId: number,
  order: Order,
): Promise<void> {
  const { docs } = await req.payload.find({
    collection: "spike-enrollments",
    where: { order: { equals: order.id } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  });
  const enrolled = new Set(docs.map(({ participantEmail }) => participantEmail));
  for (const { email } of order.participants) {
    if (!enrolled.has(email)) {
      await req.payload.create({
        collection: "spike-enrollments",
        data: {
          tenant: tenantId,
          order: order.id,
          sessionRef: order.sessionRef,
          participantEmail: email,
        },
        depth: 0,
        overrideAccess: true,
        req,
      });
    }
  }
}

/** Refuses anyone but a manager of this very site or a super admin. */
function requireManager(user: User, tenantId: number): void {
  if (!isSuperAdmin(user) && !siteIdsWithRole(user, "manager").includes(tenantId)) {
    throw new AppError("UNAUTHORIZED", "Accès refusé.", { status: 403 });
  }
}

/** Staff accept a company's purchase order: participants are enrolled now, payment comes at the due date. */
export async function confirmPurchaseOrder(
  payload: Payload,
  args: { tenantId: number; reference: string; user: User },
): Promise<void> {
  requireManager(args.user, args.tenantId);
  await inTransaction(payload, async (req) => {
    const order = await lockOrder(req, args.tenantId, args.reference);
    if (order.method !== "purchase_order" || order.status === "cancelled") {
      throw new AppError("BAD_REQUEST", "Cette commande ne peut pas être confirmée.", {
        status: 400,
      });
    }
    if (order.status === "awaiting_payment") {
      await req.payload.update({
        collection: "orders",
        id: order.id,
        data: { status: "confirmed" },
        depth: 0,
        overrideAccess: true,
        req,
      });
      await enrollParticipants(req, args.tenantId, order);
    }
  });
}

/** Staff record a bank transfer seen on the account. Only the exact amount is accepted; twice changes nothing. */
export async function recordBankTransfer(
  payload: Payload,
  args: {
    tenantId: number;
    reference: string;
    amountCents: number;
    transferReference: string;
    user: User;
  },
): Promise<void> {
  requireManager(args.user, args.tenantId);
  await inTransaction(payload, async (req) => {
    const order = await lockOrder(req, args.tenantId, args.reference);
    if (order.status === "paid" && order.transferReference === args.transferReference) {
      return;
    }
    if (order.method === "card" || !["awaiting_payment", "confirmed"].includes(order.status)) {
      throw new AppError("BAD_REQUEST", "Cette commande n'attend pas de virement.", {
        status: 400,
      });
    }
    if (args.amountCents !== order.totalCents) {
      throw new AppError("BAD_REQUEST", "Le montant reçu ne correspond pas à la commande.", {
        status: 400,
      });
    }
    await req.payload.update({
      collection: "orders",
      id: order.id,
      data: {
        status: "paid",
        paidAt: new Date().toISOString(),
        transferReference: args.transferReference,
      },
      depth: 0,
      overrideAccess: true,
      req,
    });
    await enrollParticipants(req, args.tenantId, order);
  });
}
