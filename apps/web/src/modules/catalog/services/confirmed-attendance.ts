import type { PayloadRequest } from "payload";

export type ConfirmedAttendance = {
  readonly trainingId: number;
  readonly sessionEndsAt: Date;
  readonly emails: readonly string[];
};

/**
 * Who a paid company order sends to which training, for the online courses (Task 8.2). Null unless the order is confirmed. Runs as
 * the system, in the caller's transaction.
 */
export async function findConfirmedAttendance(
  req: PayloadRequest,
  companyOrderId: number,
): Promise<ConfirmedAttendance | null> {
  const order = await req.payload.findByID({
    collection: "company-orders",
    id: companyOrderId,
    depth: 0,
    disableErrors: true,
    overrideAccess: true,
    req,
  });
  if (order?.status !== "confirmed") {
    return null;
  }
  const session = await req.payload.findByID({
    collection: "public-sessions",
    id: typeof order.session === "object" ? order.session.id : order.session,
    select: { training: true, endsAt: true },
    depth: 0,
    overrideAccess: true,
    req,
  });
  return {
    trainingId: typeof session.training === "object" ? session.training.id : session.training,
    sessionEndsAt: new Date(session.endsAt),
    emails: (order.participants ?? []).map(({ email }) => email),
  };
}
