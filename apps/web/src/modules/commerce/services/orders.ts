import { sql } from "@payloadcms/db-postgres";
import type { Payload, PayloadRequest } from "payload";
import { z } from "zod";

import { getEnv } from "../../../lib/env";
import { AppError } from "../../../lib/errors";
import type { Order } from "../../../payload-types";
import type { TenantSlug } from "../../core";
import { assertSiteMaySell } from "./legal-settings";
import { transactionSql } from "./transaction";

/** The site an operation works on: resolved from the request host by the caller, never from a client value. */
export type CommerceSite = { tenant: TenantSlug; tenantId: number };

const orderSchema = z.object({
  reference: z.string().min(8).max(100),
  customer: z.object({ name: z.string().min(1).max(200), email: z.email() }),
  // Labels and prices come from the server's own data, never from the browser.
  items: z
    .array(
      z.object({
        label: z.string().min(1).max(250),
        quantity: z.number().int().min(1).max(1000),
        unitPriceCents: z.number().int().positive().max(100_000_000),
      }),
    )
    .min(1)
    .max(50),
});
export type NewOrder = z.input<typeof orderSchema>;

type OrderContent = {
  customerName?: string | null;
  customerEmail?: string | null;
  items: { label: string; quantity: number; unitPriceCents: number }[];
};
const contentOf = ({ customerName, customerEmail, items }: OrderContent) =>
  JSON.stringify([
    customerName,
    customerEmail,
    items.map(({ label, quantity, unitPriceCents }) => [label, quantity, unitPriceCents]),
  ]);

/**
 * Creates an order waiting for its payment; the total is computed here. System write (`overrideAccess`): customers
 * have no write access to orders. The same reference with the same content gives the same order, so a double click
 * or a retry is harmless; the same reference with other content is refused.
 *
 * With `req`, the order joins the caller's transaction, to be saved together with what it pays for. Such a caller gives
 * a new reference each time: a refused insert ends its transaction, so there is no existing order to fall back on.
 */
export async function placeOrder(
  payload: Payload,
  site: CommerceSite,
  input: NewOrder,
  req?: PayloadRequest,
): Promise<Order> {
  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("BAD_REQUEST", "Commande invalide.", {
      status: 400,
      // Field names only: the values are personal data.
      context: { fields: parsed.error.issues.map(({ path }) => path.join(".")) },
    });
  }
  await assertSiteMaySell(payload, site, getEnv().DEPLOY_ENV, req);
  const { reference, customer, items } = parsed.data;
  const content = {
    customerName: customer.name,
    customerEmail: customer.email.toLowerCase(),
    items,
  };
  try {
    return await payload.create({
      collection: "orders",
      data: {
        ...content,
        reference,
        tenant: site.tenantId,
        status: "awaiting_payment",
        totalCents: items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0),
        currency: "eur",
      },
      depth: 0,
      overrideAccess: true,
      ...(req === undefined ? {} : { req }),
    });
  } catch (error) {
    if (req !== undefined) {
      throw error;
    }
    // The unique reference refused a second submission.
    const existing = await findOrder(payload, site.tenantId, reference);
    if (existing === null) {
      throw error;
    }
    if (contentOf(existing) !== contentOf(content)) {
      throw new AppError("BAD_REQUEST", "Cette commande a changé. Merci de recommencer.", {
        status: 409,
        context: { reference },
      });
    }
    return existing;
  }
}

/** Nobody will pay it any more, and no Stripe page will say so. `order` is what `lockOrder` returned in this transaction. */
export async function closeUnpaidOrder(req: PayloadRequest, order: Order): Promise<void> {
  if (order.status === "awaiting_payment") {
    await updateLockedOrder(req, order, { status: "cancelled" });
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

/**
 * The only way to change an order. Payload writes every field back, not only those in `data`, filling the others from
 * the copy it reads: without the lock, that copy may be older than a payment and would undo it. `order` is what
 * `lockOrder` returned in this same transaction.
 */
export async function updateLockedOrder(
  req: PayloadRequest,
  order: Order,
  data: Partial<
    Pick<Order, "status" | "paidAt" | "stripeSessionId" | "customerName" | "customerEmail">
  >,
): Promise<void> {
  await req.payload.update({
    collection: "orders",
    id: order.id,
    data,
    depth: 0,
    overrideAccess: true,
    req,
  });
}
